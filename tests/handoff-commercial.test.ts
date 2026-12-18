import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { platform } from './platform-fixture'
import { saleReady } from './requests'
import { day, uid } from '../server/config'
import { normalize } from '../src/core/catalog'
import { runJobs, webhookPayload, webhookHeaders, deliveryHandlers, type Handler } from '../server/jobs'
import { publishDraft } from './media-fixture'
test('В6 · отзыв, чтение, истечение, пересчёт, снятие с публикации', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    visitor = f.client()
  const project = await a.project()
  project.name = 'Текст с контактами'
  const base = a.shop + '/continue',
    open = base + '/open'
  const create = (permission: string) => visitor.call(base, { project, permission })
  const view = await create('view')
  await visitor.call(open, { key: view.key, copy: true }, 403)
  await b.call(b.shop + '/continue/open', { key: view.key }, 410)
  const response = await visitor.call(open, { key: view.key })
  assert(!JSON.stringify(response).includes(project.name))
  assert.equal(response.project, undefined)
  assert.equal(response.summary[0].w, project.items[0].w)
  assert(!JSON.stringify(response).includes('vertices'))
  await visitor.call(open, { key: view.key, revoke: 'x'.repeat(43) }, 403)
  await visitor.call(open, view)
  await visitor.call(open, { key: view.key }, 410)
  const copy = await create('copy')
  a.draft.products[0].price = 21500
  await publishDraft(a, 2)
  const updated = await visitor.call(open, { key: copy.key, copy: true })
  assert(!JSON.stringify(updated).includes(project.name))
  assert.notEqual(updated.project.room.id, project.room.id)
  assert.equal(updated.previous.total, 13500)
  assert.equal(updated.quote.total, 21500)
  const expiry = await create('copy')
  a.draft.products[0].id = uid()
  await publishDraft(a, 3)
  await visitor.call(open, { key: copy.key }, 422)
  f.tick(4 * day)
  await visitor.call(open, { key: expiry.key }, 410)
  for (const table of ['quota', 'leads', 'events'])
    assert.equal(f.db.value('SELECT count(*) FROM ' + table), 0)
})
test('В5 · версия, изоляция, запрет ответа через ссылку чтения, отзыв и повтор', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    phone = f.client()
  const data = await saleReady(f, a, '+79002223311')
  const lead = await phone.call(a.shop + '/submit', { ...data, comment: 'Приватный текст' })
  const path = a.path + '/leads/' + lead.number
  const copy = structuredClone(data.project)
  copy.items[0] = normalize({ ...copy.items[0], w: 1750 })
  const { id } = await a.call(path + '/version', { project: copy, source: lead.project })
  const share = async (offer: boolean) => await a.call(path + '/share', { id, days: 2, offer })
  const read = await share(false)
  await phone.call('offer', { key: read.url.split('#')[1] }, 410)
  const link = await share(true),
    key = link.url.split('#')[1]
  const saved = await phone.call('offer', { key })
  assert.equal(saved.project.items[0].w, 1750)
  assert.equal(saved.version, id.slice(0, 8))
  assert(!JSON.stringify(saved).includes('Приватный текст') && !JSON.stringify(saved).includes('cost'))
  for (let i = 0; i < 2; i++) await phone.call('offer', { key, decision: 'measure' })
  const card = await a.call(path)
  assert.equal(card.projects[1].project.items[0].w, 1800)
  assert.equal(card.activity.filter((e: any) => e.type === 'offer.measure').length, 1)
  await b.call(path, undefined, 403)
  await a.call(a.path + '/revoke', { id: link.id })
  await phone.call('offer', { key }, 410)
  await phone.call('offer', { key, decision: 'agree' }, 410)
})
test('В7 · подписанный вебхук, локальный приёмник теряет ответ, дедупликация и статус', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  const { secret } = await a.call(a.path + '/connections', {
    webhook: 'https://crm.example.test/receive',
    crm: true,
    chat: '',
    rotate: true,
  })
  const seen = new Set(),
    ids: string[] = []
  const receiver = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const headers = webhookHeaders(secret, raw, f.db.now)
    if (req.headers['x-forma-signature'] !== headers['X-Forma-Signature']) {
      res.writeHead(403).end()
      return
    }
    const { crm, id } = JSON.parse(raw)
    assert(!raw.includes('79002223344'))
    assert.match(crm.url, /#lead-[a-f0-9]{32}$/)
    seen.add(crm.lead)
    ids.push(id)
    res.writeHead(ids.length === 1 ? 503 : 204).end()
  })
  receiver.listen(0, '127.0.0.1')
  await once(receiver, 'listening')
  t.after(() => {
    receiver.close()
  })
  const address = receiver.address()
  assert(address && typeof address !== 'string')
  const webhook: Handler = async (db, job) => {
    const body = webhookPayload(db, job)
    const r = await fetch('http://127.0.0.1:' + address.port, {
      method: 'POST',
      headers: {
        ...webhookHeaders(secret, body, db.now),
        'content-length': String(Buffer.byteLength(body)),
      },
      body,
    })
    if (!r.ok) throw Error('retry')
  }
  const data = await saleReady(f, a, '+79002223344')
  const lead = await f.client().call(a.shop + '/submit', data)
  await runJobs(f.db, { ...deliveryHandlers, webhook })
  assert.equal(f.db.value("SELECT state FROM jobs WHERE type='webhook'"), 'queued')
  f.tick()
  await runJobs(f.db, { ...deliveryHandlers, webhook })
  assert.equal(seen.size, 1)
  assert.equal(ids.length, 2)
  assert.equal(ids[0], ids[1])
  const body = {
    company: a.id,
    lead: lead.number,
    project: lead.project,
    status: 'contacted',
    time: f.db.now,
  }
  const signature = webhookHeaders(
    secret,
    ['status', a.id, lead.number, lead.project, body.status].join('.'),
    body.time,
  )['X-Forma-Signature']
  const client = f.client()
  await client.call('crm/status', body, 403)
  for (let i = 0; i < 2; i++)
    await client.call('crm/status', body, 200, { 'x-forma-signature': signature })
  assert.equal(f.db.value("SELECT count(*) FROM activity WHERE type='crm'"), 1)
  f.tick(day)
  await client.call('crm/status', body, 403, { 'x-forma-signature': signature })
})
