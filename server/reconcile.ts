import { DB, ensure } from './db'
import { day, hour, minute } from './config'
import {
  gateway,
  Inconsistent,
  Declined,
  amountEquals,
  amountOf,
  checkoutUrl,
  shopId,
  returnUrl,
  type Remote,
  type Gateway,
  type Resource,
  type Create,
} from './gateway'
import { notify } from './jobs'
import {
  buildRequest,
  details,
  lookup,
  settle,
  inProgress,
  cancel,
  failedRenewal,
  completedRefund,
  rememberMethod,
  refunded,
  history,
  type Binding,
  type Payment,
  type Refund,
  type Transaction,
} from './accounting'

type Table = 'payments' | 'refunds' | 'bindings'
type Operation = { table: Table; item: Payment | Refund | Binding; p?: Payment }
const mismatch = 'Сведения провайдера не совпали со счётом. Нужна ручная сверка.'
const uncertain = 'Ответ не получен. Не создавайте другой платёж до сверки.'
function operation(db: DB, table: Table, id: string): Operation {
  const item = db.one<Payment | Refund | Binding>('SELECT * FROM ' + table + ' WHERE id=?', id)
  ensure(item, 'Операция не найдена', 404)
  const p =
    table === 'payments'
      ? (item as Payment)
      : table === 'refunds'
        ? lookup(db, (item as Refund).payment, item.company)
        : undefined
  return { table, item, p }
}
function verify(condition: unknown): asserts condition {
  if (!condition) throw new Inconsistent()
}
function reason(db: DB, op: Operation, description: string) {
  const { table, item, p } = op
  if (!inProgress(item.state)) {
    if (p) db.run('UPDATE payments SET review=? WHERE id=?', description, p.id)
    db.run('UPDATE ' + table + ' SET lease=0,next_check=? WHERE id=?', db.now + day, item.id)
  } else {
    db.run(
      'UPDATE ' + table + " SET state='review',problem=?,updated=?,lease=0 WHERE id=?",
      description,
      db.now,
      item.id,
    )
    if (table === 'payments')
      db.run('UPDATE payments SET review=?,url=NULL WHERE id=?', description, item.id)
  }
  if (p) {
    history(db, p.id, 'review', description)
    if (p.type === 'renewal' && p.state !== 'succeeded')
      failedRenewal(db, db.ledgerCompany(p.company), description, p)
  }
  db.audit(item.company, 'system', 'finance.review', item.id, description, { table })
  db.notice(null, 'Проверить операцию', item.id + ' · ' + description, 'finance')
}
function validatePayment(db: DB, p: Payment, r: Remote) {
  verify(
    p.provider === db.cfg.payment &&
      details(db, p).shop === shopId(db) &&
      (!p.external || p.external === r.id),
  )
  verify(
    r.recipient?.account_id === shopId(db) &&
      r.test === (p.provider !== 'live') &&
      amountEquals(r.amount, p.amount),
  )
  verify(
    r.metadata?.company === p.company &&
      r.metadata.invoice === p.id &&
      r.metadata.policy === String(p.policy),
  )
  verify(
    r.status === 'pending' ||
      (r.status === 'succeeded' && r.paid === true) ||
      (r.status === 'canceled' && !r.paid),
  )
  if (p.type === 'renewal' && r.status === 'succeeded') {
    const c = db.ledgerCompany(p.company)
    if (c.method && c.auth_generation === p.consent && r.payment_method?.id) {
      const method = db.open<{ id: string }>(c.method, 'method:' + c.id)
      verify(method.id === r.payment_method.id)
    }
  }
}
function verifyObject(db: DB, op: Operation, r: Remote) {
  const { table, item, p } = op
  verify(!item.external || r.id === item.external)
  const prior = db.one('SELECT id FROM ' + table + ' WHERE external=? AND id<>?', r.id, item.id)
  verify(!prior)
  switch (table) {
    case 'payments':
      validatePayment(db, p!, r)
      break
    case 'refunds': {
      const refund = item as Refund
      verify(
        r.payment_id === p!.external &&
          amountEquals(r.amount, refund.amount) &&
          ['pending', 'succeeded', 'canceled'].includes(r.status),
      )
      break
    }
    case 'bindings':
      verify(
        r.holder?.account_id === shopId(db) &&
          r.metadata?.company === item.company &&
          r.metadata.invoice === item.id &&
          ['pending', 'active', 'inactive'].includes(r.status),
      )
      break
  }
  if (r.confirmation?.confirmation_url) checkoutUrl(db.cfg, r)
}
function request(db: DB, op: Operation): Create {
  const { item, table, p } = op
  if (table === 'payments') return buildRequest(db, p!)
  if (table === 'bindings') {
    return {
      id: item.id,
      body: {
        type: 'bank_card',
        confirmation: { type: 'redirect', return_url: returnUrl(db, item.company) },
        metadata: { invoice: item.id, company: item.company },
      },
    }
  }
  const r = item as Refund
  const rec = details(db, p!).receipt
  return {
    id: r.id,
    body: {
      payment_id: p!.external,
      amount: amountOf(r.amount),
      ...(rec && r.amount < p!.amount
        ? { receipt: { ...rec, items: rec.items.map((i) => ({ ...i, amount: amountOf(r.amount) })) } }
        : {}),
    },
  }
}
function failed(db: DB, op: Operation, message: string) {
  const { p, table, item } = op
  if (p && table === 'payments') return cancel(db, p, message)
  db.run(
    'UPDATE ' + table + " SET lease=0,updated=?,problem=?,state='canceled' WHERE id=?",
    db.now,
    message,
    item.id,
  )
  if (p) history(db, p.id, 'refund.canceled', message)
  db.audit(item.company, 'provider', table + '.canceled', item.id, message)
  if (table === 'refunds') db.notice(null, 'Возврат отменён', item.id, 'finance')
  else notify(db, item.company, 'Привязка не завершена', message, 'billing', true)
}
const again = (attempts: number) => Math.min(15 * minute, 10000 * 2 ** Math.min(8, attempts - 1))
function apply(db: DB, op: Operation, r: Remote) {
  const { table, item, p } = op
  verifyObject(db, op, r)
  if (item.state === 'canceled') return
  if (item.state === 'succeeded') {
    verify(r.status === 'succeeded')
    if (
      table === 'payments' &&
      r.refunded_amount &&
      !amountEquals(r.refunded_amount, refunded(db, item.id)) &&
      !db.one(
        "SELECT 1 FROM refunds WHERE payment=? AND state IN ('creating','pending','review')",
        item.id,
      )
    ) {
      reason(db, op, 'Сумма возвратов в магазине отличается от учёта. Нужна сверка.')
      return
    }
    if (table !== 'bindings')
      db.run(
        'UPDATE ' + table + ' SET receipt=coalesce(?,receipt),lease=0,updated=?,next_check=? WHERE id=?',
        r.receipt_registration || null,
        db.now,
        db.now + hour,
        item.id,
      )
    return
  }
  db.run('UPDATE ' + table + ' SET external=? WHERE id=?', r.id, item.id)
  if (r.status === 'pending') {
    const next = db.now + again(item.attempts)
    const expires = r.expires_at && Date.parse(r.expires_at)
    if (table === 'payments')
      db.run(
        'UPDATE payments SET url=coalesce(?,url),expires=?,review=NULL WHERE id=?',
        checkoutUrl(db.cfg, r),
        expires || p!.expires,
        item.id,
      )
    if (table === 'bindings')
      db.run('UPDATE bindings SET url=coalesce(?,url) WHERE id=?', checkoutUrl(db.cfg, r), item.id)
    db.run(
      'UPDATE ' + table + " SET state='pending',updated=?,next_check=?,lease=0,problem=NULL WHERE id=?",
      db.now,
      next,
      item.id,
    )
    if (p && item.state !== 'pending')
      history(db, p.id, table + '.pending', 'Ожидаем окончательного статуса провайдера')
    if (p?.type === 'renewal' && table === 'payments' && db.now - item.created > minute)
      failedRenewal(db, db.ledgerCompany(p.company), 'Подтверждение платежа задерживается.', p)
    return
  }
  if (r.status === 'canceled' || r.status === 'inactive')
    return failed(db, op, 'Провайдер подтвердил отмену.')
  if (table === 'bindings') {
    const c = db.company(item.company)
    verify(
      r.saved &&
        r.status === 'active' &&
        c.auth_generation === (item as Binding).generation &&
        !c.blocked,
    )
    rememberMethod(db, c, r.id)
    db.run(
      "UPDATE bindings SET external=NULL,state='succeeded',updated=?,url=NULL,lease=0 WHERE id=?",
      db.now,
      item.id,
    )
    db.audit(item.company, 'provider', 'billing.bind', item.id, 'Способ оплаты заменён')
    notify(
      db,
      c.id,
      'Способ оплаты сохранён',
      'Управляйте продлением в настройках подписки.',
      'billing',
      true,
    )
  } else if (table === 'payments') {
    const captured = r.captured_at ? Date.parse(r.captured_at) : db.now
    verify(
      Number.isFinite(captured) &&
        captured >= p!.created - 2 * minute &&
        captured <= db.now + 2 * minute,
    )
    settle(db, p!, captured, 'Статус подтверждён магазином', r)
  } else completedRefund(db, p!, item as Refund, 'Возврат подтверждён магазином', r.receipt_registration)
  if (r.receipt_registration === 'canceled')
    db.notice(null, 'Чек не зарегистрирован', item.id, 'finance')
}

type SyncOptions = { client?: Gateway; external?: string; manual?: boolean }
// A claim survives process failure. A repeated POST always uses the same ID and body,
// and never crosses the 24-hour provider idempotency window.
export async function sync(db: DB, table: Table, id: string, options: SyncOptions = {}) {
  const started = db.now
  const op = db.tx(() => {
    const op = operation(db, table, id)
    const { item, p } = op
    if (
      item.state === 'canceled' ||
      (item.state === 'succeeded' && table === 'bindings') ||
      p?.provider === 'bank' ||
      item.lease > db.now
    )
      return
    if (item.state === 'review' && !options.manual && !options.external) return
    if (!options.manual && !options.external && item.next_check > db.now) return
    if (item.external && options.external && item.external !== options.external) return
    if (
      (p?.provider || (item as Binding).provider) !== db.cfg.payment ||
      (p ? details(db, p).shop : (item as Binding).shop) !== shopId(db)
    ) {
      reason(db, op, 'Режим или магазин изменён. Проверьте прежний договор.')
      return
    }
    if (!item.external && !options.external && item.created + 23 * hour <= db.now) {
      reason(db, op, 'Истёк безопасный срок повтора. Сверьте операцию по идентификатору магазина.')
      return
    }
    if (
      item.state === 'pending' &&
      item.created + 7 * day <= db.now &&
      !options.manual &&
      !options.external
    ) {
      reason(db, op, 'Провайдер не сообщил итог за неделю. Нужна проверка.')
      return
    }
    const c = db.ledgerCompany(item.company)
    if (
      table === 'payments' &&
      p &&
      !item.external &&
      !options.external &&
      ((p.type === 'renewal' &&
        (p.consent !== c.auth_generation ||
          !c.auto ||
          !db.cfg.recurring ||
          p.policy !== c.policy ||
          p.amount !== c.auto_amount ||
          !c.method ||
          c.paid_until !== details(db, p).end)) ||
        c.blocked)
    ) {
      if (!item.attempts) cancel(db, p, 'Платёж не инициирован из-за ограничения или отзыва согласия.')
      else
        reason(
          db,
          op,
          'Автопродление или доступ отозваны до получения номера операции. Запрос создания не повторяется.',
        )
      return
    }
    item.attempts++
    item.lease = db.now + minute
    db.run('UPDATE ' + table + ' SET lease=?,attempts=? WHERE id=?', item.lease, item.attempts, id)
    if (p && item.attempts <= 40)
      history(
        db,
        p.id,
        table + '.check',
        item.external || options.external ? 'Запрошен статус' : 'Отправлен запрос с неизменным ключом',
      )
    return op
  })
  if (!op) return
  const resource: Resource = table === 'bindings' ? 'payment_methods' : table
  let error = false
  const current = () => {
    const now = operation(db, table, id)
    return now.item.lease === op.item.lease && now.item.state === op.item.state ? now : null
  }
  try {
    const client = options.client || gateway(db)
    const known = op.item.external || options.external
    let r = await client.request(resource, known || request(db, op))
    if (!known) {
      const valid = db.tx(() => {
        const state = current()
        if (!state) return false
        verifyObject(db, state, r)
        db.run('UPDATE ' + table + ' SET external=? WHERE id=?', r.id, id)
        return true
      })
      if (!valid) return
      if (r.status !== 'pending') r = await client.request(resource, r.id)
    }
    if (table === 'refunds' && r.status === 'succeeded') {
      const original = await client.request('payments', op.p!.external!)
      validatePayment(db, op.p!, original)
      verify(original.status === 'succeeded')
    }
    db.tx(() => {
      const state = current()
      if (state) apply(db, state, r)
    })
  } catch (e) {
    error = true
    db.tx(() => {
      const now = current()
      if (!now) return
      if (e instanceof Inconsistent) return reason(db, now, mismatch)
      if (e instanceof Declined && !now.item.external && !options.external && now.item.attempts === 1)
        return failed(db, now, 'Магазин отклонил запрос. Проверьте настройки.')
      db.run(
        'UPDATE ' + table + ' SET lease=0,problem=?,updated=?,next_check=? WHERE id=?',
        uncertain,
        db.now,
        db.now + again(now.item.attempts),
        id,
      )
      if (now.p) history(db, now.p.id, 'uncertain', uncertain)
      if (now.p?.type === 'renewal' && table === 'payments' && inProgress(now.item.state))
        failedRenewal(db, db.ledgerCompany(now.p.company), uncertain, now.p)
      if (now.item.attempts === 1 || now.item.attempts === 5)
        db.notice(null, 'Задержка сверки', id + ' · ' + uncertain, 'finance')
    })
  } finally {
    db.metric(op.item.company, 'gateway.' + table, db.now - started, error)
  }
}
