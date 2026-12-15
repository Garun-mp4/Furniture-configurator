import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { DB, ensure, type Company } from './db'
import { day, hour, minute, uid } from './config'
import { idSchema, member, operator } from './identity'
import { rememberIdentity, stopRenewal } from './access'
import { externalId, gateway, shopId, simulate, amountEquals, type Gateway } from './gateway'
import { sync } from './reconcile'
import {
  createPayment,
  billingSchema,
  lookup,
  details,
  account,
  method,
  monthly,
  unsettled,
  history,
  cancel,
  settle,
  refunded,
  completedRefund,
  authorize,
  purchaseSchema,
  inProgress,
  type Payment,
  type Refund,
  type Binding,
} from './accounting'

const path = '/api/team/:company/billing'
const control = '/api/control/finance'
const reason = z.string().trim().min(3).max(500)
const evidence = z.object({ reference: z.string().trim().min(4).max(120), received: z.int().positive() })
const action = z.object({ id: idSchema, reason, confirm: z.literal(true) })
const operation = z.object({
  id: idSchema,
  kind: z.enum(['payments', 'refunds', 'bindings']).default('payments'),
})
const realMode = (db: DB) => db.cfg.payment === 'live' || db.cfg.payment === 'test'
export function statement(db: DB, p: Payment, internal = false) {
  const inv = details(db, p)
  const {
    id,
    company,
    provider,
    type,
    order_id: order,
    policy,
    created,
    updated,
    amount,
    currency,
    confirmed,
    period_start: start,
    period_end: end,
    state,
    expires,
    review,
    problem,
    receipt,
    attempts,
    revoked_at: revoked,
  } = p
  const expired = expires <= db.now
  return {
    id,
    company,
    provider,
    type,
    order,
    policy,
    created,
    updated,
    amount,
    currency,
    confirmed,
    start,
    end,
    state,
    expires,
    expired,
    auto: !!p.auto,
    url: !internal && state === 'pending' && !expired ? p.url : null,
    description: inv.description,
    bank: provider === 'bank' ? { seller: inv.seller, buyer: inv.buyer } : undefined,
    reason: review || problem,
    receipt,
    attempts,
    revoked,
    review,
    external: internal ? p.external : undefined,
    reference: internal ? p.reference : undefined,
    events: db.all<{ id: number; state: string; created: number; reason: string }>(
      'SELECT id,state,created,reason FROM payment_events WHERE payment=? ORDER BY id DESC',
      id,
    ),
    refunds: db.all<
      Pick<
        Refund,
        'id' | 'amount' | 'state' | 'created' | 'confirmed' | 'reason' | 'revoke' | 'receipt' | 'problem'
      >
    >(
      'SELECT id,amount,state,created,confirmed,reason,revoke,receipt,problem FROM refunds WHERE payment=? ORDER BY created DESC',
      id,
    ),
    refunded: refunded(db, id),
    documents: db.all<{ id: string; kind: string; name: string; created: number }>(
      'SELECT id,kind,name,created FROM financial_documents WHERE company=? AND payment=?',
      p.company,
      id,
    ),
  }
}
function readBinding(db: DB, c: Company) {
  const last = db.one<Binding>(
    'SELECT * FROM bindings WHERE company=? ORDER BY created DESC LIMIT 1',
    c.id,
  )
  if (!last || last.state === 'succeeded') return null
  return {
    id: last.id,
    state: last.state,
    problem: last.problem,
    url: last.state === 'pending' ? last.url : null,
  }
}
export function teamAccount(db: DB, c: Company) {
  const payments = db.all<Payment>('SELECT * FROM payments WHERE company=? ORDER BY created DESC', c.id)
  return {
    version: c.policy,
    amount: monthly(db, c),
    auto: !!c.auto,
    mode: db.cfg.payment,
    bank: !!db.cfg.bank || db.cfg.local,
    customer: account(db, c),
    recurring: db.cfg.recurring && db.cfg.payment !== 'disabled',
    saved: !!method(db, c),
    binding: readBinding(db, c),
    now: db.now,
    history: payments.map((p) => statement(db, p)),
    orders: db.all<{ id: string; type: string; price: number; updated: number }>(
      "SELECT id,type,price,updated FROM orders WHERE company=? AND status='agreed' AND price>0",
      c.id,
    ),
    consents: db.all<{
      id: number
      purpose: string
      version: string
      decision: number
      created: number
    }>(
      "SELECT id,purpose,version,decision,created FROM consents WHERE company=? AND purpose IN ('auto','billing') ORDER BY id DESC",
      c.id,
    ),
  }
}
function bankEntry(db: DB, target: Payment | Refund, reference: string, received: number, kind: string) {
  ensure(
    received <= db.now + minute &&
      received >= Math.floor(target.created / minute) * minute &&
      received >= db.now - 365 * day,
    'Проверьте дату поступления',
  )
  const ref = reference.trim().toUpperCase().replace(/\s+/g, ' ')
  ensure(
    db.run(
      'INSERT OR IGNORE INTO bank_references VALUES(?,?,?,?,?,?)',
      ref,
      kind,
      target.id,
      received,
      target.amount,
      db.now,
    ).changes,
    'Подтверждение уже использовано',
    409,
  )
  return ref
}

export function billingRoutes(app: FastifyInstance, db: DB) {
  app.get(path, async (req) => {
    const { c } = member(db, req, ['owner'])
    return teamAccount(db, c)
  })
  app.post(path + '/customer', async (req) => {
    const { c, user } = member(db, req, ['owner'])
    const d = billingSchema.parse(req.body)
    db.tx(() => {
      db.run('UPDATE companies SET billing=? WHERE id=?', db.seal(d, 'billing:' + c.id), c.id)
      rememberIdentity(db, c, 'inn', d.inn)
      db.audit(c.id, user.id, 'billing.customer', c.id, 'Изменены данные покупателя')
    })
    return { ok: true }
  })
  app.post(path + '/pay', async (req) => {
    const { c, user } = member(db, req, ['owner'])
    db.limit('buy:' + c.id, 12, minute)
    const d = purchaseSchema.parse(req.body)
    const p = db.tx(() => createPayment(db, db.company(c.id), user, d))
    if (p.provider !== 'bank' && p.state === 'creating') await sync(db, 'payments', p.id)
    member(db, req, ['owner'])
    return statement(db, lookup(db, p.id, c.id))
  })
  app.post(path + '/cancel-bank', async (req) => {
    const { c, user } = member(db, req, ['owner'])
    const { id } = z.object({ id: idSchema, confirm: z.literal(true) }).parse(req.body)
    db.tx(() => {
      const p = lookup(db, id, c.id)
      ensure(p.provider === 'bank' && p.state === 'pending', 'Счёт уже обработан', 409)
      cancel(db, p, 'Владелец компании отменил счёт без перевода.')
      db.audit(c.id, user.id, 'bank.cancel', p.id, 'Перевода не было')
    })
    return { ok: true }
  })
  app.post(path + '/auto', async (req) => {
    const { c, user } = member(db, req, ['owner'])
    const d = z
      .discriminatedUnion('action', [
        z.object({
          action: z.literal('start'),
          amount: z.int(),
          policy: z.int(),
          autoConsent: z.literal(true),
        }),
        z.object({ action: z.literal('stop') }),
        z.object({ action: z.literal('forget') }),
      ])
      .parse(req.body)
    db.tx(() => {
      if (d.action === 'start') authorize(db, c, user.id, d.amount, d.policy)
      else
        stopRenewal(
          db,
          c,
          user.id,
          d.action === 'stop' ? 'Отозвано владельцем' : 'Удаление привязки',
          d.action === 'forget',
        )
    })
    return { ok: true }
  })
  app.post(path + '/bind', async (req) => {
    const { c, user } = member(db, req, ['owner'])
    const { id } = z.object({ id: idSchema, accept: z.literal(true) }).parse(req.body)
    ensure(
      db.cfg.recurring &&
        db.cfg.payment !== 'disabled' &&
        c.paid_until > db.now &&
        !c.blocked &&
        !unsettled(db, c),
      'Сейчас смена способа недоступна',
      409,
    )
    ensure(!c.auto, 'Сначала отключите прежнее продление', 409)
    db.limit('bind:' + c.id, 6, hour)
    db.tx(() => {
      if (db.one('SELECT 1 FROM bindings WHERE company=? AND id=?', c.id, id)) return
      ensure(
        !db.one("SELECT 1 FROM bindings WHERE company=? AND state IN ('creating','pending')", c.id),
        'Сначала завершите начатую привязку',
        409,
      )
      db.run(
        "INSERT INTO bindings(id,company,provider,shop,generation,created,updated,state) VALUES(?,?,?,?,?,?,?,'creating')",
        id,
        c.id,
        db.cfg.payment,
        shopId(db),
        c.auth_generation,
        db.now,
        db.now,
      )
      db.consent(c.id, user.id, 'bind', c.policy, true, { id })
      db.audit(c.id, user.id, 'billing.bind.start', id, 'Запрошена замена способа оплаты')
    })
    await sync(db, 'bindings', id)
    member(db, req, ['owner'])
    return { binding: readBinding(db, c) }
  })
  app.post(path + '/check', async (req) => {
    const { c } = member(db, req, ['owner'])
    const { kind, id } = operation.parse(req.body)
    db.limit('check:' + c.id, 20, minute)
    ensure(
      db.one('SELECT 1 FROM ' + kind + ' WHERE company=? AND id=?', c.id, id),
      'Операция недоступна',
      404,
    )
    await sync(db, kind, id, { manual: true })
    return { ok: true }
  })
  app.get(path + '/document/:id', async (req, res) => {
    const { c } = member(db, req, ['owner'])
    const { id } = z.object({ id: idSchema }).parse(req.params)
    const doc = db.one<{ body: Uint8Array }>(
      'SELECT body FROM financial_documents WHERE company=? AND id=?',
      c.id,
      id,
    )
    ensure(doc, 'Документ недоступен', 404)
    return res
      .type('application/pdf')
      .header('Content-Disposition', 'attachment; filename="forma-' + id + '.pdf"')
      .send(Buffer.from(doc.body))
  })
  if (db.cfg.local && db.cfg.payment === 'local') {
    app.post(path + '/local', async (req) => {
      const { c } = member(db, req, ['owner'])
      const { id, success } = z.object({ id: idSchema, success: z.boolean().optional() }).parse(req.body)
      const p = db.one<Payment>(
        "SELECT * FROM payments WHERE id=? AND company=? AND provider='local'",
        id,
        c.id,
      )
      const b = db.one<Binding>(
        "SELECT * FROM bindings WHERE id=? AND company=? AND provider='local'",
        id,
        c.id,
      )
      ensure(p || b, 'Тестовая операция не найдена', 404)
      if (success !== undefined) {
        simulate(db, id, success)
        await sync(db, p ? 'payments' : 'bindings', id, { manual: true })
      }
      return {
        amount: p?.amount || 0,
        company: c.name,
        description: p ? details(db, p).description : 'Привязка без оплаты',
        state: p ? lookup(db, id).state : b?.state,
      }
    })
  }
  financeRoutes(app, db)
  app.post('/api/payments/notify', { bodyLimit: 100000 }, async (req) => {
    ensure(realMode(db), 'Недоступно', 404)
    const data = z
      .object({
        type: z.literal('notification'),
        event: z.string().max(80),
        object: z.object({
          id: externalId,
          metadata: z.unknown().optional(),
          payment_id: externalId.optional(),
        }),
      })
      .parse(req.body)
    await incoming(db, data)
    return { ok: true }
  })
}

export async function incoming(
  db: DB,
  data: { event: string; object: { id: string; metadata?: unknown; payment_id?: string } },
  client?: Gateway,
) {
  const { event, object } = data
  // Notifications are hints only. Resolve by the previously recorded provider ID.
  // Never apply status, amount, refund or metadata from the incoming request itself.
  const table =
    event === 'payment_method.active'
      ? 'bindings'
      : event === 'refund.succeeded'
        ? 'refunds'
        : ['payment.waiting_for_capture', 'payment.succeeded', 'payment.canceled'].includes(event)
          ? 'payments'
          : null
  if (!table) return
  const known = db.one('SELECT id FROM ' + table + ' WHERE external=?', object.id)
  if (known) {
    await sync(db, table, known.id, { external: object.id, client })
    return
  }
  if (table === 'refunds') {
    const parent =
      object.payment_id &&
      db.one<Payment>("SELECT * FROM payments WHERE external=? AND state='succeeded'", object.payment_id)
    if (!parent || parent.provider !== db.cfg.payment) return
    const remote = await (client || gateway(db)).request('refunds', object.id)
    if (remote.status === 'succeeded' && remote.payment_id === parent.external) {
      db.tx(() => {
        if (db.one('SELECT 1 FROM refunds WHERE external=?', remote.id)) return
        const local = db.one<Refund>(
          "SELECT * FROM refunds WHERE payment=? AND external IS NULL AND state='creating'",
          parent.id,
        )
        if (local) return
        if (!parent.review)
          db.notice(null, 'Проверить внешний возврат', parent.id + ' · ' + remote.id, 'finance')
        db.run("UPDATE payments SET review='Внешний возврат · нужна сверка' WHERE id=?", parent.id)
      })
    }
    return
  }
  // Recover a successful provider POST whose response was lost, after an authenticated GET.
  const meta = z.object({ invoice: idSchema, company: idSchema }).safeParse(object.metadata)
  if (!meta.success) return
  const local = db.one(
    'SELECT id FROM ' +
      table +
      " WHERE id=? AND company=? AND external IS NULL AND state IN ('creating','review')",
    meta.data.invoice,
    meta.data.company,
  )
  if (!local) return
  const r = await (client || gateway(db)).request(
    table === 'bindings' ? 'payment_methods' : 'payments',
    object.id,
  )
  if (r.metadata?.invoice !== local.id || r.metadata.company !== meta.data.company || r.id !== object.id)
    return
  await sync(db, table, local.id, { client, external: object.id })
}
function financeRoutes(app: FastifyInstance, db: DB) {
  app.get(control, async (req) => {
    operator(db, req)
    return {
      payments: db
        .all<Payment>('SELECT * FROM payments ORDER BY created DESC')
        .map((p) => statement(db, p, true)),
      grace: db.all(
        "SELECT * FROM audit WHERE action IN ('access.grace','access.extend','access.discount','auto.stop','auto.start','access.policy','refund.succeeded') ORDER BY id DESC",
      ),
      mode: db.cfg.payment,
    }
  })
  app.post(control + '/confirm', async (req) => {
    operator(db, req, true)
    const d = action.extend(evidence.shape).extend({ amount: z.int().positive() }).parse(req.body)
    return db.tx(() => {
      const p = lookup(db, d.id)
      const c = db.ledgerCompany(p.company)
      const late =
        p.state === 'canceled' &&
        p.problem?.startsWith('Срок счёта истёк') &&
        !unsettled(db, c) &&
        !db.one(
          "SELECT 1 FROM payments WHERE company=? AND created>? AND state<>'canceled' AND (order_id IS ?)",
          p.company,
          p.created,
          p.order_id,
        )
      ensure(
        p.provider === 'bank' && (p.state === 'pending' || late) && p.amount === d.amount,
        'Сумма или состояние счёта изменились. Проверьте выписку.',
        409,
      )
      ensure(p.order_id || !c.auto, 'Отключите автопродление и проверьте историю платежей', 409)
      const ref = bankEntry(db, p, d.reference, d.received, 'credit')
      db.run('UPDATE payments SET reference=? WHERE id=?', ref, p.id)
      settle(db, late ? { ...p, state: 'pending' } : p, d.received, d.reason)
      return { ok: true }
    })
  })
  app.post(control + '/sync', async (req) => {
    operator(db, req, true)
    const { id, kind, reason, external } = action
      .extend({ kind: operation.shape.kind, external: externalId.optional() })
      .parse(req.body)
    db.audit(null, 'operator', 'finance.check', id, reason, { kind })
    await sync(db, kind, id, { manual: true, external })
    return { ok: true }
  })
  app.post(control + '/case', async (req) => {
    operator(db, req, true)
    const d = action.extend({ status: z.enum(['open', 'resolved', 'absent']) }).parse(req.body)
    db.tx(() => {
      const p = lookup(db, d.id)
      if (d.status === 'absent') {
        ensure(
          p.state === 'review' && p.provider !== 'bank' && !p.external && db.now > p.created + day,
          'Сначала проверьте операцию у провайдера',
          409,
        )
        cancel(db, p, 'Провайдер подтвердил отсутствие платежа. ' + d.reason)
      } else {
        ensure(p.state === 'succeeded', 'Доступно для подтверждённой оплаты', 409)
        const c = db.ledgerCompany(p.company)
        if (d.status === 'open' && c.auto && !p.order_id)
          stopRenewal(db, c, 'operator', 'Спорная операция')
        db.run('UPDATE payments SET review=? WHERE id=?', d.status === 'open' ? d.reason : null, p.id)
      }
      history(db, p.id, 'case.' + d.status, d.reason)
      db.audit(p.company, 'operator', 'payment.case.' + d.status, p.id, d.reason)
    })
    return { ok: true }
  })
  app.post(control + '/refund', async (req) => {
    operator(db, req, true)
    const d = action
      .extend({
        request: idSchema,
        amount: z.int().positive(),
        revoke: z.boolean(),
        bank: evidence.optional(),
        external: externalId.optional(),
      })
      .parse(req.body)
    const id = db.tx(() => {
      const p = lookup(db, d.id)
      const old = db.one<Refund>(
        'SELECT * FROM refunds WHERE company=? AND request=?',
        p.company,
        d.request,
      )
      if (old) {
        ensure(
          old.payment === p.id && old.amount === d.amount && !!old.revoke === d.revoke,
          'Проверьте ключ запроса',
          409,
        )
        return old.id
      }
      const c = db.ledgerCompany(p.company)
      ensure(
        p.state === 'succeeded' && p.amount >= refunded(db, p.id) + d.amount,
        'Проверьте доступную сумму',
        409,
      )
      ensure(
        !db.one(
          "SELECT 1 FROM refunds WHERE payment=? AND state IN ('creating','pending','review')",
          p.id,
        ),
        'Дождитесь предыдущего возврата',
        409,
      )
      ensure(
        !d.revoke ||
          (!p.order_id && d.amount === p.amount && p.period_end === c.paid_until && !unsettled(db, c)),
        'Срок можно отменить только при полном возврате последнего периода без незавершённых оплат',
        409,
      )
      if (p.provider !== 'bank')
        ensure(
          (!p.review || d.external) &&
            p.external &&
            p.provider === db.cfg.payment &&
            details(db, p).shop === shopId(db),
          'Сначала разрешите расхождение или укажите номер внешнего возврата',
          409,
        )
      if (d.external)
        ensure(
          p.provider !== 'bank' && !db.one('SELECT 1 FROM refunds WHERE external=?', d.external),
          'Возврат уже учтён или операция банковская',
          409,
        )
      const id = uid()
      db.run(
        `INSERT INTO refunds(id,company,payment,amount,reason,state,created,updated,revoke,request,external)
        VALUES(?,?,?,?,?,'creating',?,?,?,?,?)`,
        id,
        c.id,
        p.id,
        d.amount,
        d.reason,
        db.now,
        db.now,
        +d.revoke,
        d.request,
        d.external || null,
      )
      db.audit(c.id, 'operator', 'refund.create', id, d.reason, {
        payment: p.id,
        amount: d.amount,
        revoke: d.revoke,
      })
      history(db, p.id, 'refund.creating', d.reason)
      if (p.provider === 'bank') {
        ensure(d.bank, 'Нужна выписка об исходящем переводе', 422)
        const r = db.one<Refund>('SELECT * FROM refunds WHERE id=?', id)!
        bankEntry(db, r, d.bank.reference, d.bank.received, 'debit')
        completedRefund(db, p, r, 'Выписка сверена')
      }
      return id
    })
    await sync(db, 'refunds', id)
    return { id }
  })
}
