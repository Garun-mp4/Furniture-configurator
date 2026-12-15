import assert from 'node:assert/strict'
import test from 'node:test'
import { platform, type Platform } from './platform-fixture'
import { uid, day, minute } from '../server/config'
import { runJobs } from '../server/jobs'
import { access } from '../server/access'
import { phoneSchema } from '../server/identity'
import { saleDraft, saleReady, type Shop } from './requests'

test('Номер, регион, пустой проект, неверная цена, сотрудник, чужой код, повтор и срок OTP', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2)
  assert.equal(phoneSchema.parse('8 (925) 000 00 01'), phoneSchema.parse('+7 925-000-00-01'))
  const buyer = f.client()
  const draft = await saleDraft(a, '+79250000001')
  const url = a.shop + '/request-code'
  await buyer.call(url, { ...draft, city: 'xx' }, 422)
  await buyer.call(url, { ...draft, project: { ...draft.project, items: [] } }, 422)
  await buyer.call(url, { ...draft, phone: a.phone }, 403)
  await buyer.call(url, { ...draft, signature: 'wrong' }, 409)
  await buyer.call(url, { ...draft, project: await b.project() }, 422)
  await buyer.call(url, { ...draft, consent: false }, 422)
  assert.equal(f.db.value("SELECT count(*) FROM challenges WHERE tenant<>''"), 0)
  const ticket = await buyer.call(url, draft)
  await buyer.call(url, draft, 429)
  const v = { id: ticket.id, code: await f.code(ticket.id), phone: draft.phone }
  await buyer.call(b.shop + '/verify', v, 410)
  await buyer.call(a.shop + '/verify', { ...v, phone: '+79250000002' }, 400)
  f.tick(6 * minute)
  await buyer.call(a.shop + '/verify', v, 410)
  const retry = await buyer.call(url, draft)
  v.code = await f.code(retry.id)
  v.id = retry.id
  const proof = await buyer.call(a.shop + '/verify', v)
  await buyer.call(a.shop + '/verify', v, 410)
  const sale = { ...draft, ...proof, request: uid(), send: true }
  await buyer.call(
    b.shop + '/submit',
    { ...sale, project: await b.project(), city: b.draft.zones[0].id },
    409,
  )
  await buyer.call(a.shop + '/submit', { ...sale, phone: '+79250000002' }, 403)
  await buyer.call(a.shop + '/submit', { ...sale, send: false }, 422)
  assert.equal(f.db.value('SELECT count(*) FROM quota'), 0)
  await buyer.call(a.shop + '/submit', sale)
  f.tick()
  await buyer.call(b.shop + '/submit', await saleReady(f, b, sale.phone))
  assert.equal(f.db.value('SELECT count(*) FROM quota'), 2)
})

test('Последнее место, две вкладки, повтор телефона и доступ к третьему проекту', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  const buyer = f.client()
  const url = a.shop + '/submit'
  const first = await saleReady(f, a, '8 (925) 111 22 33')
  const [r1, retry] = await Promise.all([buyer.call(url, first), buyer.call(url, first)])
  assert.deepEqual(r1, retry)
  await buyer.call(url, { ...first, request: uid() }, 410)
  f.tick()
  const repeat = await buyer.call(url, await saleReady(f, a, '+79251112233'))
  assert.equal(repeat.number, r1.number)
  assert.notEqual(repeat.project, r1.project)
  assert.equal(access(f.db, f.db.company(a.id)).remaining, 2)
  await buyer.call(url, await saleReady(f, a, '+79251112234'))
  assert(
    (await a.call(a.path)).notices.some((n: { title: string }) => n.title.includes('Осталось одно')),
  )
  const contenders = await Promise.all(['+79251112235', '+79251112236'].map((p) => saleReady(f, a, p)))
  const result = await Promise.all(
    contenders.map((payload) =>
      f.app.inject({
        url: '/api/' + url,
        method: 'POST',
        payload,
        headers: { host: f.db.cfg.url.host, 'x-forma': '1' },
      }),
    ),
  )
  assert.deepEqual(result.map((r) => r.statusCode).sort(), [200, 423])
  const winner = result.findIndex((r) => r.statusCode === 200)
  const last = result[winner].json()
  assert.deepEqual(await buyer.call(url, contenders[winner]), last)
  assert.equal(f.db.value('SELECT count(*) FROM leads'), 3)
  assert.equal(f.db.value('SELECT count(*) FROM projects'), 4)
  assert.equal(f.db.value('SELECT sum(delta) FROM quota'), 3)
  assert.equal(f.db.value('SELECT count(*) FROM challenges WHERE tenant=? AND used IS NULL', a.id), 0)
  const card = await a.call(a.path + '/leads/' + last.number)
  assert.equal(card.projects[0].id, last.project)
  assert.equal((await a.site()).accepting, false)
  await buyer.call(a.shop + '/request-code', await saleDraft(a, '+79251112237'), 423)
  const res = await a.call(a.path + '/leads/' + last.number + '/share', { id: last.project, days: 2 })
  const key = res.url.split('#')[1]
  const shared = await buyer.call('project', { key })
  assert.equal(shared.quote.total, 13500)
  assert(!JSON.stringify(shared).includes(card.customer.phone))
  await a.call(a.path + '/revoke', { id: res.id })
  await buyer.call('project', { key }, 410)
})

test('Сбой БД откатывает запись и код. Сбой почты повторяется без потери лида. Спор решается один раз', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    root = await f.owner()
  const draft = await saleReady(f, a, '+79250007711')
  const buyer = f.client()
  f.db.sql.exec("CREATE TRIGGER broken BEFORE INSERT ON quota BEGIN SELECT RAISE(ABORT,'test'); END;")
  await buyer.call(a.shop + '/submit', draft, 500)
  assert.equal(f.db.value('SELECT count(*) FROM leads'), 0)
  assert.equal(f.db.value('SELECT count(*) FROM projects'), 0)
  assert.equal(f.db.value('SELECT count(*) FROM quota'), 0)
  f.db.sql.exec('DROP TRIGGER broken')
  const r = await buyer.call(a.shop + '/submit', draft)
  await runJobs(f.db, {
    mail: async () => {
      throw Error('offline')
    },
  })
  assert.equal(f.db.value("SELECT count(*) FROM jobs WHERE state='queued'"), 1)
  f.tick()
  await runJobs(f.db)
  assert.equal(f.db.value("SELECT count(*) FROM jobs WHERE state='queued'"), 0)
  const d = await a.call(a.path + '/leads/' + r.number + '/dispute', {
    category: 'spam',
    comment: 'Проверить контакт',
  })
  assert.equal(access(f.db, f.db.company(a.id)).used, 1)
  const action = { id: d.id, approve: true, reason: 'Проверено владельцем' }
  await root.renew()
  await root.call('control/dispute', action)
  await root.call('control/dispute', action, 409)
  assert.equal(access(f.db, f.db.company(a.id)).used, 0)
  await buyer.call(a.shop + '/request-code', draft, 422)
  const normal = await buyer.call(a.shop + '/submit', await saleReady(f, a, '+79250007712'))
  const d2 = await a.call(a.path + '/leads/' + normal.number + '/dispute', {
    category: 'duplicate',
    comment: 'Проверить дубликат',
  })
  await root.call('control/dispute', { ...action, id: d2.id, approve: false })
  assert.equal(access(f.db, f.db.company(a.id)).used, 1)
})

test('Цена изменилась во время ввода, сервер требует новое согласие, старая версия остаётся', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    buyer = f.client()
  const first = await saleReady(f, a, '+79250001001'),
    second = await saleReady(f, a, '+79250001002')
  const result = await buyer.call(a.shop + '/submit', { ...first, total: 1 })
  assert.equal(result.quote.total, 13500)
  const p = a.draft.products[0]
  p.price = 19200
  await a.call(a.path + '/draft', { draft: a.draft, revision: 2 }, 200, {}, 'PUT')
  await a.call(a.path + '/site', { action: 'publish', revision: 3 })
  const conflict = await buyer.call(a.shop + '/submit', second, 409)
  assert.equal(conflict.details.quote.total, 19200)
  assert.equal(
    (
      await buyer.call(a.shop + '/submit', {
        ...second,
        signature: conflict.details.signature,
        consentVersion: conflict.details.quote.release,
      })
    ).quote.total,
    19200,
  )
  assert.equal((await buyer.call(a.shop + '/submit', first)).quote.total, 13500)
  assert.equal((await a.call(a.path + '/project/' + result.project)).quote.total, 13500)
  p.status = 'archive'
  a.draft.products.push({ ...p, id: uid(), sku: 'NEW', status: 'available' })
  await a.call(a.path + '/draft', { draft: a.draft, revision: 3 }, 200, {}, 'PUT')
  await a.call(a.path + '/site', { action: 'publish', revision: 4 })
  await buyer.call(a.shop + '/quote', { project: first.project }, 422)
  assert.equal((await a.call(a.path + '/project/' + result.project)).quote.total, 13500)
})
