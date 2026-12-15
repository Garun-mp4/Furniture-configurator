import test from 'node:test'
import assert from 'node:assert/strict'
import { platform, secret, type Platform } from './platform-fixture'
import { saleDraft, saleReady, type Shop } from './requests'
import { uid, day } from '../server/config'
import { simulate } from '../server/gateway'
import { lookup } from '../server/accounting'
import { billingCycle } from '../server/renewals'
import { access } from '../server/access'
import { maintenance } from '../server/retention'
import { summary } from '../server/admin'
import { sync } from '../server/reconcile'

const password = { password: secret }
const order = {
  provider: 'online',
  policy: 1,
  amount: 790000,
  auto: true,
  autoConsent: true,
  accept: true,
}
const phone = '+79259920123'
async function close(f: Platform, a: Shop) {
  f.tick()
  const path = a.path + '/privacy'
  const body = { ...password, slug: a.slug }
  const { id } = await a.call(path + '/code', body)
  return a.call(path + '/delete', { ...body, id, code: await f.code(id), confirm: true })
}
async function request(f: Platform, a: Shop, lead: string, kind: string) {
  f.tick()
  const d = { phone, lead, kind, confirm: true },
    path = a.shop + '/privacy'
  const { id } = await f.client().call(path + '/code', d)
  const verify = { ...d, id, code: await f.code(id) }
  return {
    verify,
    send: (extra = {}, status = 200) =>
      f.client().call(path + '/request', { ...verify, ...extra }, status),
  }
}
test('Данные покупателя доступны только по номеру заявки и отдельному коду. Удаление закрывает все версии, квоту не меняет', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    buyer = f.client(),
    db = f.db
  const loaded = await saleReady(f, a, phone)
  const r = await buyer.call(a.shop + '/submit', { ...loaded, name: 'Первое имя', advertising: true })
  const base = a.path + '/leads/' + r.number
  await a.call(base, {
    updated: db.now,
    stage: 'estimate',
    manager: a.owner,
    next: null,
    note: 'Только менеджеру',
  })
  const url = await a.call(base + '/share', { id: r.project, days: 2 })
  const key = url.url.split('#')[1]
  assert((await buyer.call('project', { key })).project)
  f.tick()
  const second = await buyer.call(b.shop + '/submit', await saleReady(f, b, phone))
  const fingerprints = db.all('SELECT contact_key FROM leads')
  assert.notEqual(fingerprints[0].contact_key, fingerprints[1].contact_key)
  const copy = await request(f, a, r.number, 'copy')
  await buyer.call(b.shop + '/privacy/request', copy.verify, 410)
  await copy.send({ lead: second.number }, 410)
  const result = await copy.send()
  assert.equal(result.data.customer.phone, phone)
  assert.equal(result.data.customer.name, 'Первое имя')
  assert.equal(result.data.versions.length, 1)
  assert(!JSON.stringify(result).includes('Только менеджеру'))
  assert(!JSON.stringify(result).includes(second.number))
  assert.equal(result.data.terms[0].consent, a.draft.consent)
  await copy.send({}, 410)
  const correction = await request(f, a, r.number, 'correct')
  await correction.send({ name: 'Новое имя', comment: 'Время после обеда' })
  assert.equal((await a.call(base)).customer.name, 'Новое имя')
  const ads = await request(f, a, r.number, 'withdraw')
  await ads.send()
  const row = await a.call(a.path + '/privacy')
  assert.equal(row.consents[0].decision, 0)
  assert.equal(row.consents[0].purpose, 'marketing')
  const victim = await request(f, a, r.number, 'copy')
  await victim.send({ kind: 'delete' }, 403)
  await a.call(base)
  f.tick()
  await buyer.call(
    a.shop + '/privacy/code',
    { phone, lead: r.number, kind: 'delete', confirm: true },
    429,
  )
  f.tick(day / 24)
  const erase = await request(f, a, r.number, 'delete')
  await erase.send()
  await a.call(base, undefined, 404)
  await buyer.call('project', { key }, 410)
  await a.call(a.path + '/project/' + r.project, undefined, 410)
  for (const name of ['projects', 'submissions', 'activity', 'links'])
    assert.equal(db.value('SELECT count(*) FROM ' + name + ' WHERE company=?', a.id), 0)
  assert.equal(db.value('SELECT contact FROM leads WHERE id=?', r.number), null)
  assert.equal(access(db, db.company(a.id)).used, 1)
  assert.equal((await b.call(b.path + '/leads')).length, 1)
  assert.equal((await a.call(a.path + '/report')).contacts, 0)
  assert(!JSON.stringify(await a.call(a.path + '/privacy')).includes(phone))
  f.tick()
  const before = db.value('SELECT count(*) FROM jobs')
  await buyer.call(a.shop + '/request-code', await saleDraft(a, phone), 410)
  assert.equal(db.value('SELECT count(*) FROM jobs'), before)
  assert.equal(access(db, db.company(a.id)).used, 1)
})
test('Адресная выгрузка владельца без привязок и секретов. Удаление компании гасит продление, сессии доступа, приглашения и ссылки', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    staff = await f.register(3),
    db = f.db
  const root = a.path + '/privacy'
  const invite = await a.call(a.path + '/invite', { email: staff.email, role: 'manager' })
  await staff.call('team/join', invite)
  await staff.call(root + '/export', password, 403)
  await staff.call(
    root + '/erase-lead',
    { ...password, lead: uid(), confirm: true, basis: 'request' },
    403,
  )
  const link = await a.call(a.path + '/site', { revision: 2, action: 'preview' })
  const data = await saleReady(f, a, phone)
  const lead = await f.client().call(a.shop + '/submit', data)
  const p = await a.call(a.path + '/billing/pay', { ...order, request: uid() })
  await a.call(a.path + '/billing/local', { id: p.id, success: true })
  assert.equal(db.company(a.id).auto, 1)
  const { secret: key } = await a.call(a.path + '/connections', {
    webhook: 'https://example.test/receiver',
    chat: '',
    rotate: true,
  })
  const customer = await a.call(root + '/export', password)
  const exported = JSON.stringify(customer)
  assert.equal(customer.data.leads[0].order.id, lead.number)
  assert.equal(customer.data.company.slug, a.slug)
  for (const blocked of [
    b.id,
    b.phone,
    b.email,
    secret,
    key,
    data.proof,
    link.url,
    db.company(a.id).method!,
  ])
    assert(!exported.includes(blocked))
  await b.call(root + '/export', password, 403)
  await a.call(root + '/code', { slug: b.slug, ...password }, 400)
  await a.call(root + '/code', { slug: a.slug, password: uid() }, 403)
  const pending = await a.call(a.path + '/invite', { email: b.email, role: 'manager' })
  await close(f, a)
  await staff.call(a.path, undefined, 403)
  await a.call(a.path, undefined, 403)
  await b.call('team/join', pending, 410)
  await a.call(a.shop + '/site', undefined, 404)
  await f.client().call('preview', { key: link.url.split('#')[1] }, 410)
  assert.equal((await b.site()).name, 'Фабрика 2')
  const past = db.ledgerCompany(a.id)
  assert.equal(past.auto, 0)
  assert.equal(past.method, null)
  assert(past.deleted)
  assert.equal(lookup(db, p.id).state, 'succeeded')
  for (const key of [
    'leads',
    'invites',
    'domains',
    'links',
    'assets',
    'orders',
    'jobs',
    'members',
    'events',
    'releases',
    'catalogs',
  ])
    assert.equal(db.value('SELECT count(*) FROM ' + key + ' WHERE company=?', a.id), 0)
  await a.call('team/create', { name: 'Другая', slug: a.slug, accept: true, policy: 1 }, 409)
  const next = await a.call('team/create', {
    name: 'Другая',
    slug: 'next-name',
    accept: true,
    policy: 1,
  })
  await a.call('team/' + next.id + '/site', { action: 'publish', revision: 1 }, 422)
  assert.equal(db.company(next.id).review, 'pending')
  f.tick(40 * day)
  await billingCycle(db)
  assert.equal(db.value('SELECT count(*) FROM payments'), 1)
})
test('Запоздавшее поступление после закрытия отмечено для возврата, бизнес не воскресает', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    db = f.db
  const p = await a.call(a.path + '/billing/pay', { ...order, request: uid() })
  await close(f, a)
  simulate(db, p.id, true)
  await sync(db, 'payments', p.id, { manual: true })
  const row = lookup(db, p.id)
  assert.equal(row.state, 'succeeded')
  assert.match(row.review!, /закрытия/)
  assert.equal(row.period_end, null)
  assert.throws(() => db.company(a.id))
  assert.equal(db.ledgerCompany(a.id).auto, 0)
  const owner = await f.owner()
  await owner.renew()
  await owner.call('control/finance/case', {
    id: p.id,
    status: 'resolved',
    reason: 'Проверена оплата, возврат подтверждён',
    confirm: true,
  })
  await owner.call('control/finance/refund', {
    id: p.id,
    amount: 790000,
    request: uid(),
    reason: 'Закрытие',
    revoke: false,
    confirm: true,
  })
  assert.equal(summary(db).cash, 0)
  assert.equal(db.value('SELECT count(*) FROM jobs WHERE company=?', a.id), 0)
})
test('Аккаунт владельца нельзя удалить в обход передачи. Остальные сессии отозваны после удаления', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    staff = await f.register(2),
    other = f.client()
  await a.call('team/personal/code', password, 409)
  await staff.call('team/join', await a.call(a.path + '/invite', { email: staff.email, role: 'editor' }))
  await other.call('login', { email: staff.email, ...password })
  const info = await staff.call('team/personal/export', password)
  assert.equal(info.data.companies.length, 1)
  assert(!JSON.stringify(info).includes(secret))
  f.tick()
  const { id } = await staff.call('team/personal/code', password)
  await staff.call('team/personal/delete', { ...password, id, code: await f.code(id), confirm: true })
  await other.call('team', undefined, 401)
  assert.equal((await a.call(a.path)).members.length, 1)
})
test('Очистка соблюдает действующую публикацию, сроки контактов, документов и агрегированную статистику', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    db = f.db
  const res = await f.client().call(a.shop + '/submit', await saleReady(f, a, phone))
  const p = await a.call(a.path + '/billing/pay', {
    ...order,
    request: uid(),
    auto: false,
    autoConsent: false,
  })
  await a.call(a.path + '/billing/local', { id: p.id, success: true })
  const snapshot = db.company(a.id).published
  db.run(
    "INSERT INTO financial_documents VALUES(?,?,?,'invoice',?,?,?)",
    uid(),
    a.id,
    p.id,
    'Проверка',
    Buffer.from('test'),
    db.now,
  )
  const prev = await a.call(a.path + '/site', { action: 'preview', revision: 2 })
  f.tick(100 * day)
  maintenance(db)
  assert(db.value('SELECT count(*) FROM data_totals') > 0)
  assert.equal(db.value('SELECT count(*) FROM events'), 0)
  assert.equal(db.value('SELECT count(*) FROM challenges'), 0)
  assert.equal(db.value('SELECT count(*) FROM sessions'), 0)
  assert.equal(db.value('SELECT count(*) FROM links WHERE id=?', prev.id), 0)
  assert.equal(db.value('SELECT count(*) FROM projects WHERE lead=?', res.number), 1)
  f.tick(266 * day)
  assert.equal(maintenance(db)?.leads, 1)
  assert.equal(db.value('SELECT count(*) FROM projects'), 0)
  assert.equal(db.value('SELECT count(*) FROM financial_documents'), 1)
  assert.equal(db.company(a.id).published, snapshot)
  assert.equal(access(db, db.company(a.id)).remaining, 2)
  assert.throws(() => db.run('DELETE FROM audit'))
  f.tick(8 * 366 * day)
  db.run(
    'INSERT INTO legal_holds VALUES(?,?,?,?)',
    a.id,
    db.now,
    db.now + 2 * day,
    'Действует обязательство',
  )
  maintenance(db)
  assert.equal(db.value('SELECT count(*) FROM financial_documents'), 1)
  f.tick(3 * day)
  maintenance(db)
  assert.equal(db.value('SELECT count(*) FROM financial_documents'), 0)
  assert.equal(db.value('SELECT count(*) FROM payments'), 0)
  assert.equal(summary(db).cash, 790000)
  assert.equal((await a.site()).products[0].base, 13500)
  assert.equal(db.value('PRAGMA integrity_check'), 'ok')
})
test('У оплатившей компании новые обращения связаны внутри карточки. Отказ от предложений действует во всех текущих заявках этого номера только у этой компании', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    buyer = f.client()
  const send = async (shop: Shop) => {
    f.tick()
    return (
      await buyer.call(shop.shop + '/submit', {
        ...(await saleReady(f, shop, phone)),
        advertising: true,
      })
    ).number
  }
  const first = await send(a)
  const path = a.path + '/billing'
  const p = await a.call(path + '/pay', { ...order, request: uid() })
  await a.call(path + '/local', { id: p.id, success: true })
  const second = await send(a),
    third = await send(a),
    foreign = await send(b)
  const card = (id: string) => a.call(a.path + '/leads/' + id)
  const initial = await card(first)
  assert.deepEqual(
    initial.related.map((r: { id: string }) => r.id),
    [third, second],
  )
  assert(initial.marketing)
  await (await request(f, a, third, 'withdraw')).send()
  for (const id of [first, second, third]) assert.equal((await card(id)).marketing, false)
  assert((await b.call(b.path + '/leads/' + foreign)).marketing)
  await a.call(a.path + '/leads/' + foreign, undefined, 404)
  assert.equal(access(f.db, f.db.company(a.id)).used, 1)
})
