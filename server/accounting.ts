import { Temporal } from '@js-temporal/polyfill'
import { z } from 'zod'
import { DB, ensure, decode, type Company, type User } from './db'
import { day, minute, uid } from './config'
import { amountOf, receipt, returnUrl, shopId, type Receipt, type Remote } from './gateway'
import { notify } from './jobs'
import { stopRenewal } from './access'
import { idSchema } from './identity'
import type { Draft } from '../src/platform/schema'

export type Lifecycle = 'creating' | 'pending' | 'review' | 'succeeded' | 'canceled'
export type Transaction = {
  id: string
  company: string
  created: number
  updated: number
  external: string | null
  state: Lifecycle
  next_check: number
  attempts: number
  lease: number
  problem: string | null
}
export type Payment = Transaction & {
  provider: string
  type: 'month' | 'renewal' | 'service'
  receipt: string | null
  policy: number
  expires: number
  amount: number
  currency: 'RUB'
  url: string | null
  confirmed: number | null
  period_start: number | null
  period_end: number | null
  auto: number
  consent: number
  details: string
  review: string | null
  reference: string | null
  order_id: string | null
  revoked_at: number | null
}
export type Refund = Transaction & {
  amount: number
  payment: string
  reason: string
  revoke: number
  confirmed: number | null
  receipt: string | null
}
export type Binding = Omit<Transaction, 'state'> & {
  provider: string
  generation: number
  shop: string
  url: string | null
  state: Lifecycle
}
export const billingSchema = z.object({
  name: z.string().trim().min(2).max(220),
  inn: z
    .string()
    .trim()
    .regex(/^(?:\d{10}|\d{12})$/, 'ИНН должен состоять из 10 или 12 цифр'),
  kpp: z
    .string()
    .trim()
    .regex(/^$|^\d{9}$/, 'КПП должен состоять из 9 цифр')
    .default(''),
  address: z.string().trim().min(5).max(500),
})
export type Requisites = z.infer<typeof billingSchema>
export type Invoice = {
  shop: string
  description: string
  returnUrl: string
  receipt?: Receipt
  buyer?: Requisites
  seller?: string
  zone: string
  actor: string
  end: number
}
export type SavedMethod = { provider: string; shop: string; id: string }
export const purchaseSchema = z.object({
  request: idSchema,
  provider: z.enum(['online', 'bank']),
  policy: z.int(),
  amount: z.int().positive(),
  accept: z.literal(true),
  auto: z.boolean().default(false),
  autoConsent: z.boolean().default(false),
  order: idSchema.optional(),
})
export type Purchase = z.infer<typeof purchaseSchema>
export function monthly(db: DB, c: Company) {
  const price = db.terms(c.policy).price
  return price ? Math.round((price * (100 - c.discount)) / 100) : null
}
export function details(db: DB, p: Payment) {
  return db.open<Invoice>(p.details, 'invoice:' + p.id)
}
export function method(db: DB, c: Company) {
  return c.method ? db.open<SavedMethod>(c.method, 'method:' + c.id) : null
}
export function account(db: DB, c: Company) {
  return c.billing ? db.open<Requisites>(c.billing, 'billing:' + c.id) : null
}
export function timeZone(c: Company) {
  return decode<Draft>(c.draft).timezone
}
export function newPeriod(start: number, anchor: number | null, zone: string) {
  const date = Temporal.Instant.fromEpochMilliseconds(start).toZonedDateTimeISO(zone)
  const target = date.with({ day: 1 }).add({ months: 1 })
  const original = anchor || date.day
  return {
    start,
    end: target.with({ day: Math.min(original, target.daysInMonth) }).epochMilliseconds,
    anchor: original,
    zone,
  }
}
export function renewPeriod(c: Company, paid: number, zone: string, scheduled = false) {
  const continued = c.paid_until >= paid || (scheduled && c.paid_until > 0)
  return newPeriod(
    continued ? c.paid_until : paid,
    continued ? c.anchor : null,
    (continued && c.billing_zone) || zone,
  )
}
export function history(db: DB, payment: string, state: string, reason: string) {
  db.run(
    'INSERT INTO payment_events(payment,state,created,reason) VALUES(?,?,?,?)',
    payment,
    state,
    db.now,
    reason,
  )
}
export function lookup(db: DB, id: string, company?: string) {
  const p = db.one<Payment>('SELECT * FROM payments WHERE id=?', id)
  ensure(p && (!company || p.company === company), 'Счёт не найден', 404)
  return p
}
export const inProgress = (s: Lifecycle) => ['creating', 'pending', 'review'].includes(s)
export function unsettled(db: DB, c: Company) {
  return db.one<Payment>(
    "SELECT * FROM payments WHERE company=? AND order_id IS NULL AND state IN ('creating','pending','review')",
    c.id,
  )
}
export function requireMethod(db: DB, c: Company) {
  const m = method(db, c)
  ensure(
    m && m.provider === db.cfg.payment && m.shop === shopId(db) && db.cfg.recurring,
    'Способ оплаты недоступен. Выполните привязку заново.',
    409,
  )
  return m.id
}
export function authorize(db: DB, c: Company, actor: string, amount: number, version: number) {
  ensure(
    c.paid_until > db.now && !c.blocked && !unsettled(db, c),
    'Сейчас автопродление недоступно',
    409,
  )
  ensure(c.policy === version && monthly(db, c) === amount, 'Условия изменились. Проверьте сумму.', 409)
  requireMethod(db, c)
  db.consent(c.id, actor, 'auto', version, true, {
    amount,
    currency: 'RUB',
    date: c.paid_until,
    generation: c.auth_generation,
  })
  db.run('UPDATE companies SET auto=1,auto_policy=?,auto_amount=? WHERE id=?', version, amount, c.id)
  db.audit(c.id, actor, 'auto.start', c.id, 'Согласовано автоматическое продление', {
    amount,
    version,
    end: c.paid_until,
  })
}
export function createPayment(db: DB, c: Company, owner: User, d: Purchase, renewal = false) {
  const existing = db.one<Payment>(
    'SELECT * FROM payments WHERE company=? AND request=?',
    c.id,
    d.request,
  )
  if (existing) {
    ensure(
      existing.policy === d.policy &&
        existing.amount === d.amount &&
        !!existing.auto === d.auto &&
        existing.order_id === (d.order || null) &&
        (existing.provider === 'bank') === (d.provider === 'bank'),
      'Идентификатор уже использован для другого счёта',
      409,
    )
    return existing
  }
  ensure(!c.blocked && !c.deleted, 'Платежи ограничены. Обратитесь в поддержку.', 423)
  ensure(owner.email_ok && owner.phone_key, 'Подтвердите контакты до оплаты', 409)
  const provider = d.provider === 'bank' ? 'bank' : db.cfg.payment
  const methodRequired = d.auto || renewal
  const terms = db.terms(c.policy)
  ensure(provider !== 'disabled', 'Онлайн-оплата временно недоступна', 503)
  ensure(c.policy === d.policy, 'Условия изменились. Обновите страницу.', 409)
  let amount = monthly(db, c)
  let description = 'Forma · ' + terms.name + ' · один календарный месяц'
  if (d.order) {
    const order = db.one<{ price: number; type: string; status: string }>(
      'SELECT price,type,status FROM orders WHERE company=? AND id=?',
      c.id,
      d.order,
    )
    ensure(
      order?.price && order.status === 'agreed' && !methodRequired,
      'Сначала согласуйте стоимость услуги',
      409,
    )
    ensure(
      !db.one("SELECT 1 FROM payments WHERE order_id=? AND state<>'canceled'", d.order),
      'Для услуги уже есть счёт',
      409,
    )
    amount = order.price
    description =
      'Forma · ' +
      (order.type === 'model' ? 'Подготовка 3D-модели' : 'Индивидуальный дизайн') +
      ' · заказ ' +
      d.order.slice(0, 8)
  } else {
    ensure(!unsettled(db, c), 'Уже есть незавершённый платёж. Сначала проверьте его статус.', 409)
    ensure(
      !c.auto || renewal,
      'Отключите автопродление перед ручной оплатой. Оплаченный срок сохранится.',
      409,
    )
  }
  ensure(amount && d.amount === amount, 'Сумма изменилась. Проверьте актуальную цену.', 409)
  if (renewal) {
    ensure(
      c.auto && c.auto_amount === amount && c.auto_policy === c.policy && c.paid_until <= db.now,
      'Автопродление не согласовано',
      409,
    )
    requireMethod(db, c)
  }
  if (methodRequired)
    ensure(
      provider !== 'bank' && db.cfg.recurring && (d.autoConsent || renewal),
      'Нужно отдельное согласие на автопродление',
      422,
    )
  const buyer = account(db, c)
  const seller = db.cfg.bank || (db.cfg.local ? 'Локальный пример. Не предназначен для перевода.' : '')
  if (provider === 'bank') ensure(seller && buyer, 'Нужны реквизиты обеих сторон', 409)
  const id = uid()
  const actor = renewal ? 'system' : owner.id
  const type = d.order ? 'service' : renewal ? 'renewal' : 'month'
  const state = provider === 'bank' ? 'pending' : 'creating'
  const invoice: Invoice = {
    shop: shopId(db),
    description,
    actor,
    zone: timeZone(c),
    end: c.paid_until,
    returnUrl: returnUrl(db, c.id),
    ...(provider === 'bank'
      ? { buyer: buyer!, seller }
      : { receipt: receipt(db.cfg, owner.email, amount, description) }),
  }
  db.run(
    `INSERT INTO payments(id,company,policy,type,provider,state,amount,created,updated,expires,auto,consent,details,order_id,request,next_check)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    c.id,
    c.policy,
    type,
    provider,
    state,
    amount,
    db.now,
    db.now,
    db.now + (provider === 'bank' ? 7 * day : day),
    +d.auto,
    c.auth_generation,
    db.seal(invoice, 'invoice:' + id),
    d.order || null,
    d.request,
    db.now,
  )
  if (!renewal) {
    db.consent(c.id, actor, 'billing', c.policy, true, { id, amount, provider, currency: 'RUB', type })
    if (d.auto)
      db.consent(c.id, actor, 'auto', c.policy, true, { id, amount, generation: c.auth_generation })
  }
  history(
    db,
    id,
    state,
    provider === 'bank' ? 'Счёт выставлен. Требуется сверка поступления.' : 'Операция зарегистрирована',
  )
  db.audit(c.id, actor, 'payment.create', id, description, {
    type,
    provider,
    amount,
    auto: d.auto,
    policy: c.policy,
  })
  return lookup(db, id)
}
export function buildRequest(db: DB, p: Payment) {
  const c = db.company(p.company)
  const spec = details(db, p)
  const recurring = p.type === 'renewal'
  if (recurring)
    ensure(
      c.auto &&
        !c.blocked &&
        c.auth_generation === p.consent &&
        p.amount === c.auto_amount &&
        c.policy === p.policy &&
        c.paid_until === spec.end,
      'Продление отозвано',
      409,
    )
  const body = {
    capture: true,
    description: spec.description,
    amount: amountOf(p.amount),
    metadata: { invoice: p.id, company: p.company, policy: String(p.policy) },
    receipt: spec.receipt,
    ...(recurring
      ? { payment_method_id: requireMethod(db, c) }
      : {
          confirmation: { type: 'redirect', return_url: spec.returnUrl },
          ...(p.auto ? { save_payment_method: true } : {}),
        }),
  }
  return { id: p.id, body }
}

export function rememberMethod(db: DB, c: Company, id: string) {
  const m: SavedMethod = { id, provider: db.cfg.payment, shop: shopId(db) }
  db.run('UPDATE companies SET method=? WHERE id=?', db.seal(m, 'method:' + c.id), c.id)
}

// Invoked in the caller's write transaction after independent provider verification.
export function settle(db: DB, p: Payment, at: number, reason: string, remote?: Remote) {
  if (!inProgress(p.state)) return
  const c = db.ledgerCompany(p.company)
  const spec = details(db, p)
  const span =
    p.order_id || c.deleted
      ? null
      : renewPeriod(c, at, spec.zone, p.type === 'renewal' && c.paid_until === spec.end)
  ensure(
    db.run(
      `UPDATE payments SET state='succeeded',confirmed=?,period_start=?,period_end=?,updated=?,url=NULL,review=NULL,problem=NULL,lease=0,
    receipt=?,next_check=? WHERE id=? AND confirmed IS NULL`,
      at,
      span?.start ?? null,
      span?.end ?? null,
      db.now,
      remote?.receipt_registration || null,
      db.now + 15 * minute,
      p.id,
    ).changes,
    'Счёт уже обработан',
    409,
  )
  if (c.deleted) {
    db.run(
      'UPDATE payments SET review=? WHERE id=?',
      'Поступление после закрытия компании. Проверьте возврат.',
      p.id,
    )
    history(db, p.id, 'succeeded', reason)
    db.audit(c.id, 'provider', 'payment.closed', p.id, reason, { amount: p.amount, paidAt: at })
    db.notice(
      null,
      'Проверить возврат',
      'Поступление после прекращения обслуживания · ' + p.id,
      'finance',
    )
    return
  }
  if (span) {
    db.run(
      'UPDATE companies SET paid_until=?,anchor=?,billing_zone=?,grace_until=0,paid_once=1 WHERE id=?',
      span.end,
      span.anchor,
      span.zone,
      c.id,
    )
    if (
      p.type === 'month' &&
      p.auto &&
      c.auth_generation === p.consent &&
      p.policy === c.policy &&
      !c.blocked &&
      monthly(db, c) === p.amount
    ) {
      const opt = remote?.payment_method
      if (opt?.saved && opt.id && db.cfg.recurring && span.end > db.now) {
        rememberMethod(db, c, opt.id)
        db.run(
          'UPDATE companies SET auto=1,auto_amount=?,auto_policy=? WHERE id=?',
          p.amount,
          p.policy,
          c.id,
        )
        db.audit(c.id, spec.actor, 'auto.start', p.id, 'Согласие при оплате подтверждено', {
          amount: p.amount,
          version: p.policy,
        })
      } else
        notify(
          db,
          c.id,
          'Автопродление не подключено',
          'Не удалось сохранить способ оплаты. Месяц оплачен, продление вручную.',
          'billing',
          true,
        )
    }
  } else {
    ensure(
      db.run(
        "UPDATE orders SET status='paid',seq=seq+1,updated=? WHERE company=? AND id=? AND status='agreed'",
        db.now,
        c.id,
        p.order_id,
      ).changes,
      'Заказ уже изменился. Передайте оплату на сверку.',
      409,
    )
    db.run(
      "INSERT INTO order_history(company,order_id,created,actor,status,message,price) VALUES(?,?,?,'system','paid','Платёж за разовую услугу подтверждён',?)",
      c.id,
      p.order_id,
      db.now,
      p.amount,
    )
    db.notice(null, 'Оплачена услуга', 'Заказ № ' + p.order_id!.slice(0, 8), 'production')
  }
  history(db, p.id, 'succeeded', reason)
  db.audit(c.id, p.provider === 'bank' ? 'operator' : 'provider', 'payment.succeeded', p.id, reason, {
    amount: p.amount,
    paidAt: at,
    previous: c.paid_until,
    span,
    blocked: !!c.blocked,
  })
  notify(
    db,
    c.id,
    'Оплата подтверждена',
    span
      ? 'Подписка оплачена до ' +
          formatDate(span.end, timeZone(c)) +
          (c.blocked ? '. Ограничение доступа сохраняется.' : '')
      : 'Платёж за разовую услугу подтверждён.',
    p.order_id ? 'services' : 'billing',
    true,
  )
}
const formatDate = (n: number, timeZone: string) =>
  new Date(n).toLocaleString('ru-RU', { timeZone, dateStyle: 'long', timeStyle: 'short' })
export function failedRenewal(db: DB, c: Company, reason: string, p?: Payment) {
  const terms = db.terms(p?.policy || c.policy)
  const spec = p ? details(db, p) : undefined
  if (
    !c.paid_once ||
    !c.paid_until ||
    c.paid_until > db.now ||
    (spec && spec.end !== c.paid_until) ||
    c.blocked
  )
    return
  const end = c.paid_until + terms.graceDays * day
  if (c.grace_until < end) {
    db.run('UPDATE companies SET grace_until=? WHERE id=?', end, c.id)
    db.audit(c.id, 'system', 'access.grace', p?.id || c.id, reason, { from: c.paid_until, until: end })
    notify(
      db,
      c.id,
      'Не удалось продлить подписку',
      'Доступ до ' +
        formatDate(end, timeZone(c)) +
        '. ' +
        reason +
        ' Проверьте статус перед ручной оплатой.',
      'billing',
      true,
    )
  }
}
export function cancel(db: DB, p: Payment, reason: string) {
  if (!inProgress(p.state)) return
  const c = db.ledgerCompany(p.company)
  db.run(
    "UPDATE payments SET state='canceled',url=NULL,updated=?,lease=0,problem=?,review=NULL WHERE id=?",
    db.now,
    reason,
    p.id,
  )
  if (p.type === 'renewal') {
    failedRenewal(db, c, reason, p)
    if (c.auto && c.auth_generation === p.consent) stopRenewal(db, c, 'system', reason)
  }
  db.audit(c.id, 'system', 'payment.canceled', p.id, reason, { amount: p.amount })
  history(db, p.id, 'canceled', reason)
  if (!c.deleted)
    notify(db, c.id, 'Платёж отменён', reason + ' Можно повторить оплату вручную.', 'billing', true)
}

export function refunded(db: DB, id: string) {
  return db.value(
    "SELECT coalesce(sum(amount),0) FROM refunds WHERE payment=? AND state='succeeded'",
    id,
  )
}
export function completedRefund(db: DB, p: Payment, r: Refund, reason: string, receipt?: string) {
  if (!inProgress(r.state)) return
  const c = db.ledgerCompany(r.company)
  const total = refunded(db, p.id) + r.amount
  ensure(total <= p.amount, 'Возврат превышает поступление', 409)
  db.run(
    "UPDATE refunds SET state='succeeded',updated=?,confirmed=?,lease=0,receipt=?,next_check=?,problem=NULL WHERE id=?",
    db.now,
    db.now,
    receipt || null,
    db.now + 15 * minute,
    r.id,
  )
  let newEnd = c.paid_until
  if (total === p.amount && r.revoke && p.period_end) {
    if (c.paid_until === p.period_end) {
      newEnd = Math.min(c.paid_until, Math.max(p.period_start || 0, db.now))
      db.run('UPDATE companies SET paid_until=?,grace_until=0 WHERE id=?', newEnd, c.id)
      db.run('UPDATE payments SET revoked_at=? WHERE id=?', db.now, p.id)
      if (c.auto) stopRenewal(db, c, 'operator', 'Возврат оплаченного периода')
    } else {
      db.notice(
        null,
        'Проверить срок после возврата',
        c.name + ' · срок успел измениться, автоматическая корректировка пропущена.',
        'finance',
      )
      db.run('UPDATE payments SET review=? WHERE id=?', 'После возврата требуется сверка периода', p.id)
    }
  }
  if (!c.deleted && total === p.amount && p.order_id) {
    db.run(
      "UPDATE orders SET status='refunded',seq=seq+1,updated=? WHERE company=? AND id=?",
      db.now,
      c.id,
      p.order_id,
    )
    db.run(
      'UPDATE links SET revoked=? WHERE id=(SELECT link_id FROM orders WHERE company=? AND id=?)',
      db.now,
      c.id,
      p.order_id,
    )
    db.run(
      "INSERT INTO order_history(company,order_id,created,actor,status,message,price) VALUES(?,?,?,'system','refunded','Оплата возвращена',?)",
      c.id,
      p.order_id,
      db.now,
      p.amount,
    )
  }
  history(db, p.id, 'refund.succeeded', reason + ' · ' + r.reason)
  db.audit(c.id, p.provider === 'bank' ? 'operator' : 'provider', 'refund.succeeded', r.id, r.reason, {
    payment: p.id,
    amount: r.amount,
    total,
    oldEnd: c.paid_until,
    newEnd,
  })
  if (!c.deleted)
    notify(
      db,
      c.id,
      'Возврат подтверждён',
      r.reason +
        ' · ' +
        (r.amount / 100).toLocaleString('ru-RU') +
        ' ₽. ' +
        (newEnd === c.paid_until
          ? 'Срок доступа сохранён.'
          : 'Срок скорректирован до ' + formatDate(newEnd, timeZone(c))),
      'billing',
      true,
    )
}
