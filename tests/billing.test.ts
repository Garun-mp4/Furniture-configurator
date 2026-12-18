import test from 'node:test'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { platform, secret, type Platform } from './platform-fixture'
import { saleReady, type Shop } from './requests'
import { day, hour, minute, uid, config, token } from '../server/config'
import { access } from '../server/access'
import { runJobs } from '../server/jobs'
import { amountOf, gateway, simulate, yoo, type Gateway } from '../server/gateway'
import { newPeriod, lookup, refunded, createPayment } from '../server/accounting'
import { billingCycle } from '../server/renewals'
import { sync } from '../server/reconcile'
import { incoming } from '../server/billing'

const order = (auto = false) =>
  ({
    request: uid(),
    provider: 'online',
    policy: 1,
    amount: 790000,
    accept: true,
    auto,
    autoConsent: auto,
  }) as const
type Org = Awaited<ReturnType<Platform['company']>>
const billing = (a: Org) => a.path + '/billing'
async function pay(a: Org, auto = false, success = true) {
  const row = await a.call(billing(a) + '/pay', order(auto))
  assert.equal(row.state, 'pending')
  await a.call(billing(a) + '/local', { id: row.id, success })
  return row.id as string
}
const customer = {
  name: 'Учебный плательщик',
  inn: '1234567890',
  address: 'Данные для локальной проверки',
}
const setupBank = async (a: Org) => a.call(billing(a) + '/customer', customer)
const reason = { reason: 'Учебная операция сверена', confirm: true }
const bank = (id: string, received: number, reference = uid()) => ({
  ...reason,
  id,
  received,
  reference,
  amount: 790000,
})
const credit = 'control/finance/confirm',
  debit = 'control/finance/refund'
const simulateDay = (f: Platform, at: number) => f.tick(at - f.db.now)

test('Календарный месяц, часовой пояс, високосный февраль и восстановление исходного дня', () => {
  for (const [year, feb] of [
    [2027, 28],
    [2028, 29],
    [2100, 28],
  ]) {
    const first = newPeriod(Date.UTC(year, 0, 31, 9), null, 'Europe/Moscow')
    assert.equal(first.end, Date.UTC(year, 1, feb, 9))
    const second = newPeriod(first.end, first.anchor, 'Europe/Moscow')
    assert.equal(second.end, Date.UTC(year, 2, 31, 9))
    const east = newPeriod(Date.UTC(year, 0, 31, 22), null, 'Asia/Vladivostok')
    assert.equal(east.anchor, 1)
    assert.equal(east.end, Date.UTC(year, 1, feb, 22))
  }
})

test('Переход из исчерпанного теста. Оплата привязана к организации. Повтор, ложный возврат, потерянное и запоздалое событие', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    buyer = f.client(),
    path = billing(a)
  for (const phone of ['+79256789011', '+79256789012', '+79256789013'])
    await buyer.call(a.shop + '/submit', await saleReady(f, a, phone))
  assert.equal(access(f.db, f.db.company(a.id)).mode, 'limit')
  const d = order()
  await a.call(path + '/pay', { ...d, amount: 5 }, 409)
  await a.call(path + '/pay', { ...d, auto: true }, 422)
  const [p, dupe] = await Promise.all([a.call(path + '/pay', d), a.call(path + '/pay', d)])
  assert.equal(p.id, dupe.id)
  assert.equal(f.db.value('SELECT count(*) FROM payments'), 1)
  await a.call(path + '/pay', order(), 409)
  await b.call(billing(b) + '/check', { id: p.id }, 404)
  await b.call(path + '/local', { id: p.id, success: true }, 403)
  await buyer.call(path + '/local', { id: p.id, success: true }, 401)
  const raw = lookup(f.db, p.id)
  const event = { event: 'payment.succeeded', object: { id: raw.external!, status: 'succeeded' } }
  await incoming(f.db, event)
  const back = await f.app.inject({
    url: '/app?tab=billing&success=1',
    headers: { host: f.db.cfg.url.host },
  })
  assert.equal(back.statusCode, existsSync('dist/app.html') ? 200 : existsSync('dist') ? 503 : 404)
  assert.equal(f.db.company(a.id).paid_once, 0)
  assert.equal((await a.call(path)).history[0].state, 'pending')
  simulate(f.db, p.id, true)
  const at = f.db.now
  f.tick(3 * minute)
  await billingCycle(f.db)
  assert.equal(f.db.company(a.id).paid_until, Date.UTC(2028, 1, 29, 9))
  assert.equal(lookup(f.db, p.id).confirmed, at)
  await Promise.all([
    incoming(f.db, event),
    incoming(f.db, { ...event, event: 'payment.canceled' }),
    sync(f.db, 'payments', p.id, { manual: true }),
  ])
  assert.equal(f.db.value("SELECT count(*) FROM audit WHERE action='payment.succeeded'"), 1)
  assert.equal(f.db.company(b.id).paid_once, 0)
  assert.equal(f.db.company(a.id).auto, 0)
  const fourth = await buyer.call(a.shop + '/submit', await saleReady(f, a, '+79256789014'))
  f.tick()
  const repeat = await buyer.call(a.shop + '/submit', await saleReady(f, a, '+79256789014'))
  assert.notEqual(fourth.number, repeat.number)
  assert.equal(f.db.value('SELECT sum(delta) FROM quota'), 3)
  await pay(a)
  assert.equal(f.db.company(a.id).paid_until, Date.UTC(2028, 2, 31, 9))
})

test('Отказ первой оплаты без льготы, истёкшая ссылка, отзыв согласия до подтверждения и сохранение срока', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(3),
    path = billing(a)
  await pay(a, true, false)
  assert.equal(f.db.company(a.id).grace_until, 0)
  const old = await a.call(path + '/pay', order())
  f.tick(2 * hour)
  await billingCycle(f.db)
  assert.equal(lookup(f.db, old.id).state, 'canceled')
  const p = await a.call(path + '/pay', order(true))
  await a.call(path + '/auto', { action: 'forget' })
  await a.call(path + '/local', { id: p.id, success: true })
  const c = f.db.company(a.id)
  assert(c.paid_once && !c.auto && !c.method)
  assert.equal(access(f.db, c).remaining, 3)
  simulateDay(f, c.paid_until)
  await billingCycle(f.db)
  assert.equal(access(f.db, f.db.company(a.id)).mode, 'expired')
  assert.equal((await a.site()).accepting, false)
  assert.equal(f.db.value("SELECT count(*) FROM payments WHERE type='renewal'"), 0)
})

test('Напоминание, одно автопродление, отвязка, смена способа и отмена без потери оплаченного периода', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    path = billing(a)
  await pay(a, true)
  const c = f.db.company(a.id)
  assert(c.auto && c.method)
  await a.call(path + '/pay', order(), 409)
  simulateDay(f, c.paid_until - 2 * day)
  await billingCycle(f.db)
  await billingCycle(f.db)
  await runJobs(f.db)
  assert.equal(f.db.value("SELECT count(*) FROM renewal_notices WHERE kind='auto'"), 1)
  simulateDay(f, c.paid_until)
  await Promise.all([billingCycle(f.db), billingCycle(f.db)])
  const next = f.db.company(a.id)
  assert.equal(next.paid_until, Date.UTC(2028, 2, 31, 9))
  assert.equal(f.db.value("SELECT count(*) FROM payments WHERE type='renewal'"), 1)
  await a.call(path + '/auto', { action: 'forget' })
  assert(!f.db.company(a.id).method)
  const id = uid()
  await a.call(path + '/bind', { id, accept: true })
  await a.call(path + '/local', { id, success: true })
  assert(f.db.company(a.id).method)
  assert(!f.db.company(a.id).auto)
  await a.call(path + '/auto', { action: 'start', policy: 1, amount: 790000, autoConsent: true })
  assert(f.db.company(a.id).auto)
  simulateDay(f, next.paid_until - 2 * day)
  await billingCycle(f.db)
  await runJobs(f.db)
  await a.call(path + '/auto', { action: 'stop' }, 401)
  await a.call('login', { email: a.email, password: secret })
  await a.call(path + '/auto', { action: 'stop' })
  assert.equal(f.db.company(a.id).paid_until, next.paid_until)
  simulateDay(f, next.paid_until)
  await billingCycle(f.db)
  assert.equal(access(f.db, f.db.company(a.id)).mode, 'expired')
  assert.equal(f.db.value("SELECT count(*) FROM payments WHERE type='renewal'"), 1)
})

test('Отказ продления даёт три дня, ручной платёж восстанавливает работу. После первой неудачи попыток больше нет', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  await pay(a, true)
  const c = f.db.company(a.id)
  simulateDay(f, c.paid_until - 2 * day)
  await billingCycle(f.db)
  await runJobs(f.db)
  simulateDay(f, c.paid_until)
  const local = gateway(f.db)
  let attempts = 0
  const refused: Gateway = {
    request: async (kind, d) => {
      if (typeof d !== 'string') attempts++
      return { ...(await local.request(kind, d)), paid: false, status: 'canceled' }
    },
  }
  await billingCycle(f.db, refused)
  const failed = f.db.company(a.id)
  assert.equal(failed.grace_until, c.paid_until + 3 * day)
  assert(!failed.auto)
  assert.equal(access(f.db, failed).mode, 'grace')
  assert((await a.site()).accepting)
  f.tick(3 * day)
  await billingCycle(f.db, refused)
  assert.equal(attempts, 1)
  assert.equal(access(f.db, f.db.company(a.id)).mode, 'expired')
  assert(!(await a.site()).accepting)
  await a.call('login', { email: a.email, password: secret })
  await pay(a)
  assert((await a.site()).accepting)
  assert.equal(f.db.company(a.id).grace_until, 0)
})
test('Если уведомление не доставлено или согласие отозвано после сбоя, нет автоматического повтора', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2)
  await pay(a, true)
  await pay(b, true)
  const c = f.db.company(a.id)
  simulateDay(f, c.paid_until - 2 * day)
  await billingCycle(f.db)
  await runJobs(f.db, {
    mail: async (_, j) => {
      if (j.company === a.id) throw Error('offline')
    },
  })
  simulateDay(f, c.paid_until)
  let charges = 0
  const uncertain: Gateway = {
    request: async () => {
      charges++
      throw Error('сбой связи')
    },
  }
  await billingCycle(f.db, uncertain)
  assert.equal(charges, 1)
  assert(!f.db.company(a.id).auto)
  assert.equal(f.db.value('SELECT count(*) FROM payments WHERE company=?', a.id), 1)
  await b.call(billing(b) + '/auto', { action: 'forget' })
  f.tick(15 * minute)
  await billingCycle(f.db, uncertain)
  assert.equal(charges, 1)
  const r = await b.call(billing(b))
  assert.equal(r.history[0].state, 'review')
  await b.call(billing(b) + '/pay', order(), 409)
})
test('Безналичная оплата, уникальная выписка, разовые услуги, полный и частичный возвраты и блокировка', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    op = await f.owner()
  await op.renew()
  const path = billing(a)
  const d = { ...order(), provider: 'bank' }
  await a.call(path + '/pay', d, 409)
  await setupBank(a)
  const p = await a.call(path + '/pay', d)
  assert.equal(p.bank.buyer.inn, customer.inn)
  assert(!f.db.company(a.id).paid_once)
  await a.call(credit, bank(p.id, f.db.now), 401)
  const transfer = bank(p.id, f.db.now)
  await op.call(credit, { ...transfer, amount: 1 }, 409)
  await op.call(credit, transfer)
  const until = f.db.company(a.id).paid_until
  const document = uid(),
    bytes = Buffer.from('%PDF-1.4\n% synthetic access fixture\n%%EOF')
  f.db.run(
    'INSERT INTO financial_documents VALUES(?,?,?,?,?,?,?)',
    document,
    a.id,
    p.id,
    'invoice',
    'test.pdf',
    bytes,
    f.db.now,
  )
  const download = await f.app.inject({
    url: '/api/' + path + '/document/' + document,
    headers: { cookie: a.cookie, host: f.db.cfg.url.host },
  })
  assert.equal(download.statusCode, 200)
  assert.deepEqual(download.rawPayload, bytes)
  await b.call(billing(b) + '/document/' + document, undefined, 404)
  await op.call(credit, transfer, 409)
  assert.equal(f.db.company(a.id).paid_until, until)
  await setupBank(b)
  assert.equal(f.db.company(b.id).review, 'pending')
  const other = await b.call(billing(b) + '/pay', { ...d, request: uid() })
  await op.call(credit, { ...transfer, id: other.id }, 409)
  assert.equal(f.db.company(b.id).paid_until, 0)
  const service = uid()
  f.db.run(
    "INSERT INTO orders(id,company,type,brief,files,status,created,updated,price) VALUES(?,?,'model','Тест','[]','agreed',?,?,790000)",
    service,
    a.id,
    f.db.now,
    f.db.now,
  )
  const invoice = await a.call(path + '/pay', { ...d, request: uid(), order: service })
  await op.call(credit, bank(invoice.id, f.db.now))
  assert.equal(f.db.company(a.id).paid_until, until)
  let summary = await op.call('control')
  assert.equal(summary.cash, 1580000)
  assert.equal(summary.mrr, 790000)
  const small = {
    id: p.id,
    request: uid(),
    amount: 100000,
    revoke: false,
    bank: { reference: uid(), received: f.db.now },
    ...reason,
  }
  await op.call(debit, { ...small, revoke: true }, 409)
  await op.call(debit, small)
  await op.call(debit, small)
  assert.equal(f.db.company(a.id).paid_until, until)
  assert.equal(refunded(f.db, p.id), 100000)
  assert.equal((await op.call('control')).cash, 1480000)
  const online = await a.call(path + '/pay', order())
  await op.call('control/manage', { ...reason, company: a.id, action: 'block' })
  await a.call(path + '/local', { id: online.id, success: true })
  const blocked = f.db.company(a.id)
  assert.equal(access(f.db, blocked).mode, 'blocked')
  assert(blocked.paid_until > until)
  await op.call(debit, { id: online.id, request: uid(), amount: 790000, revoke: true, ...reason })
  assert.equal(lookup(f.db, online.id).revoked_at, f.db.now)
  assert.equal(f.db.company(a.id).paid_until, until)
  await a.call(a.shop + '/site', undefined, 404)
  await op.call('control/manage', { ...reason, company: a.id, action: 'unblock' })
  assert((await a.site()).accepting)
})

test('Адаптер ЮKassa. Один и тот же запрос после потери ответа, чек, сверка магазином и отсутствие реквизитов карт', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    cfg = f.db.cfg
  Object.assign(cfg, {
    payment: 'test',
    shop: '123456',
    shopSecret: 'test_' + token(),
    receipt: 'provider',
    receiptMode: 'full_payment',
    receiptSubject: 'service',
    vat: 1,
  })
  const d = order(true)
  const p = f.db.tx(() => createPayment(f.db, f.db.company(a.id), f.db.user(a.owner), d))
  const raw = {
    id: uid(),
    test: true,
    amount: amountOf(p.amount),
    recipient: { account_id: cfg.shop },
    paid: true,
    status: 'succeeded',
    metadata: { invoice: p.id, company: a.id, policy: '1' },
    receipt_registration: 'succeeded',
    payment_method: { id: uid(), saved: true, card: { first6: 'should_not_be_stored' } },
  }
  const keys: string[] = [],
    bodies: string[] = [],
    methods: string[] = []
  const client = yoo(cfg, async (input, init) => {
    assert(String(input).startsWith('https://api.yookassa.ru/v3/payments'))
    methods.push(init!.method!)
    if (init?.method === 'POST') {
      keys.push(new Headers(init.headers).get('idempotence-key')!)
      bodies.push(String(init.body))
      if (bodies.length === 1) return new Response('перерыв', { status: 500 })
    }
    return Response.json(raw)
  })
  await sync(f.db, 'payments', p.id, { client })
  assert.equal(lookup(f.db, p.id).state, 'creating')
  assert.equal(f.db.company(a.id).paid_once, 0)
  await a.call(billing(a) + '/pay', order(), 409)
  await Promise.all([
    sync(f.db, 'payments', p.id, { client, manual: true }),
    sync(f.db, 'payments', p.id, { client, manual: true }),
  ])
  assert.deepEqual(methods, ['POST', 'POST', 'GET'])
  assert.deepEqual(keys, [p.id, p.id])
  assert.equal(bodies[0], bodies[1])
  const request = JSON.parse(bodies[0])
  assert.equal(request.receipt.customer.email, a.email)
  assert.equal(request.receipt.items[0].amount.value, '7900.00')
  assert(request.capture && request.save_payment_method)
  assert.equal(lookup(f.db, p.id).receipt, 'succeeded')
  const saved = await a.call(billing(a))
  assert(!JSON.stringify(saved).includes('should_not_be_stored'))
  assert(!JSON.stringify(saved).includes(raw.payment_method.id))
  assert(!JSON.stringify(saved).includes(cfg.shopSecret!))
  assert(saved.saved && saved.auto)
  await incoming(f.db, { event: 'payment.canceled', object: { id: raw.id } }, client)
  assert.equal(f.db.value("SELECT count(*) FROM audit WHERE action='payment.succeeded'"), 1)
})

test('Отклонены неверный магазин, валюта, сумма, режим и связь. После окна идемпотентности создание не повторяется', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  for (const partial of [
    { recipient: { account_id: 'wrong' } },
    { test: false },
    { amount: { currency: 'USD', value: '7900.00' } },
    { amount: amountOf(1) },
    { metadata: { company: a.id, invoice: 'broken' } },
    { paid: false },
  ]) {
    const p = f.db.tx(() => createPayment(f.db, f.db.company(a.id), f.db.user(a.owner), order()))
    const client: Gateway = {
      request: async () => ({
        id: uid(),
        test: true,
        amount: amountOf(p.amount),
        recipient: { account_id: 'local' },
        paid: true,
        status: 'succeeded',
        metadata: { invoice: p.id, company: a.id, policy: '1' },
        ...partial,
      }),
    }
    await sync(f.db, 'payments', p.id, { client })
    assert.equal(lookup(f.db, p.id).state, 'review')
    assert(!f.db.company(a.id).paid_once)
    f.db.run("UPDATE payments SET state='canceled' WHERE id=?", p.id)
  }
  let n = 0
  const p = f.db.tx(() => createPayment(f.db, f.db.company(a.id), f.db.user(a.owner), order()))
  const outage: Gateway = {
    request: async () => {
      n++
      throw Error('offline')
    },
  }
  await sync(f.db, 'payments', p.id, { client: outage })
  f.tick(day)
  await sync(f.db, 'payments', p.id, { client: outage })
  assert.equal(n, 1)
  assert.equal(lookup(f.db, p.id).state, 'review')
  assert(!f.db.company(a.id).paid_once)
})

test('Выданная скидка останавливает автопродление. Ручная оплата требует новой суммы', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    op = await f.owner()
  await pay(a, true)
  await op.renew()
  await op.call('control/manage', { ...reason, company: a.id, action: 'discount', value: 25 })
  assert(!f.db.company(a.id).auto)
  const p = billing(a)
  await a.call(p + '/pay', order(), 409)
  const d = { ...order(), amount: 592500 }
  const paid = await a.call(p + '/pay', d)
  await a.call(p + '/local', { id: paid.id, success: true })
  const c = f.db.company(a.id)
  assert.equal(c.paid_until, Date.UTC(2028, 2, 31, 9))
  assert.equal((await op.call('control')).cash, 790000 + 592500)
})

test('Обязательная изоляция тестовых и рабочих платежей', () => {
  const base = {
    FORMA_ENV: 'production',
    FORMA_KEY: token(),
    FORMA_URL: 'https://forma.example.test',
    FORMA_DATA: 'artifacts/unittest',
  }
  for (const mode of ['local', 'test', 'live'])
    assert.throws(() => config({ ...base, YOOKASSA_MODE: mode }))
  assert.throws(() =>
    config({
      ...base,
      YOOKASSA_MODE: 'live',
      PAYMENTS_LIVE_APPROVED: 'yes',
      YOOKASSA_SHOP: 'test',
      YOOKASSA_KEY: 'test_' + token(),
      RECEIPTS: 'external',
    }),
  )
  assert.throws(() =>
    config({
      ...base,
      FORMA_ENV: 'staging',
      YOOKASSA_MODE: 'test',
      YOOKASSA_SHOP: 'test',
      YOOKASSA_KEY: 'live_' + token(),
    }),
  )
  assert.equal(config(base).payment, 'disabled')
})

test('Возврат ожидает подтверждения провайдера и не дублируется после повтора события', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    id = await pay(a)
  const refund = uid(),
    p = lookup(f.db, id)
  const old = f.db.company(a.id).paid_until
  f.db.run(
    "INSERT INTO refunds(id,company,payment,amount,reason,state,created,updated,revoke,request) VALUES(?,?,?,12300,'Тест','creating',?,?,0,?)",
    refund,
    a.id,
    id,
    f.db.now,
    f.db.now,
    uid(),
  )
  const local = gateway(f.db)
  const slow: Gateway = {
    request: async (kind, d) => ({ ...(await local.request(kind, d)), status: 'pending' }),
  }
  await sync(f.db, 'refunds', refund, { client: slow })
  assert.equal(refunded(f.db, id), 0)
  const external = f.db.value<string>('SELECT external FROM refunds WHERE id=?', refund)
  const notice = { event: 'refund.succeeded', object: { id: external, payment_id: p.external! } }
  await Promise.all([incoming(f.db, notice), incoming(f.db, notice)])
  await incoming(f.db, notice)
  assert.equal(refunded(f.db, id), 12300)
  assert.equal(f.db.company(a.id).paid_until, old)
  assert.equal(f.db.value("SELECT count(*) FROM audit WHERE action='refund.succeeded'"), 1)
})
