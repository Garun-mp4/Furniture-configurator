import test from 'node:test'
import assert from 'node:assert/strict'
import { platform } from './platform-fixture'
import { uid, day } from '../server/config'
import { runJobs, localInbox } from '../server/jobs'
import { processAsset } from '../server/assetWorker'
import { saleDraft } from './requests'
import { upload, table } from './media-fixture'

const reason = { reason: 'Проверка аварийного режима', confirm: true }
test('Потолок SMS проверяется и в очереди. Снижение предела прерывает повтор, расход и задержка видны оператору', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    op = await f.owner(),
    buyer = f.client(),
    { db } = f
  const path = 'control/sms-cap'
  const first = db.usage('sms:all').count
  assert.equal(first, 1)
  await op.call(path, { ...reason, cap: 2 }, 428)
  await op.renew()
  await a.call(path, { ...reason, cap: 2 }, 401)
  await op.call(path, { ...reason, cap: db.cfg.smsCap + 1 }, 422)
  await op.call(path, { cap: 2 }, 422)
  await op.call(path, { ...reason, cap: 2 })
  const request = a.shop + '/request-code'
  const { id } = await buyer.call(request, await saleDraft(a, '+79559997701'))
  await buyer.call(request, await saleDraft(a, '+79559997702'), 429)
  f.tick(3200)
  let attempts = 0
  const errors = {
    sms: async () => {
      attempts++
      throw new Error('confidential transport log')
    },
  }
  await runJobs(db, errors, 1, 'codes')
  assert.equal(db.usage('sms:all').count, 2)
  assert.equal(db.usage('sms:' + a.id).count, 1)
  await op.call(path, { ...reason, cap: 0 })
  f.tick(6000)
  await runJobs(db, errors, 1, 'codes')
  assert.equal(attempts, 1)
  const job = db.one('SELECT state,id FROM jobs WHERE challenge=?', id)!
  assert.equal(job.state, 'failed')
  await op.call('control/retry', { ...reason, id: job.id }, 400)
  const summary = await op.call('control/ops')
  assert.equal(summary.resources[0].sms, 1)
  assert.equal(summary.cap, 0)
  assert.equal(summary.sms, 2)
  assert(!JSON.stringify(summary).includes('confidential'))
  assert(!JSON.stringify(summary).includes('795599977'))
  assert(
    summary.metrics.some(
      (m: { name: string; maximum: number }) => m.name === 'delay:code:sms' && m.maximum >= 3200,
    ),
  )
  assert((await op.call('control')).notices.some((n: { title: string }) => n.title === 'Расход SMS'))
  await op.call(path, { ...reason, cap: 3 })
  const next = await buyer.call(request, await saleDraft(a, '+79559997703'))
  await f.code(next.id)
  assert.equal(db.usage('sms:all').count, 3)
  assert.equal(db.value('SELECT count(*) FROM quota'), 0)
  f.tick(day)
  assert.equal(db.usage('sms:all').count, 0)
})

test('Устаревший код и закрытый магазин не тратят остаток. Коды обходят очередь обычных сообщений', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    buyer = f.client(),
    { db } = f
  const old = db.enqueue(a.id, 'mail', { title: 'Старое письмо', address: a.email })
  const request = a.shop + '/request-code',
    phone = '+79109997701'
  const { id } = await buyer.call(request, await saleDraft(a, phone))
  f.tick()
  const fresh = await buyer.call(request, await saleDraft(a, phone))
  await runJobs(db, undefined, 2)
  assert.equal(db.value<string>('SELECT state FROM jobs WHERE id=?', old), 'queued')
  assert.equal(db.usage('sms:' + a.id).count, 1)
  assert(!localInbox(db).some((m) => m.challenge === id))
  assert(localInbox(db).some((m) => m.challenge === fresh.id))
  f.tick()
  const canceled = await buyer.call(request, await saleDraft(a, phone))
  db.run('UPDATE companies SET paused=1 WHERE id=?', a.id)
  await runJobs(db, undefined, 2, 'codes')
  assert.equal(db.value<string>('SELECT state FROM jobs WHERE challenge=?', canceled.id), 'skipped')
  assert.equal(db.usage('sms:' + a.id).count, 1)
  assert.equal(db.value<string>('SELECT state FROM jobs WHERE id=?', old), 'queued')
  await runJobs(db, undefined, 2, 'regular')
  assert.equal(db.value<string>('SELECT state FROM jobs WHERE id=?', old), 'done')
})

test('Трафик учитывается по проверенному контексту. Запреты и чужие идентификаторы не приписываются другой фабрике', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    op = await f.owner(),
    { db } = f
  const traffic = (id: string) =>
    db.value("SELECT coalesce(sum(total),0) FROM metrics WHERE name='traffic.bytes' AND company=?", id)
  const before = traffic(a.id),
    second = traffic(b.id)
  const payload = await f.app.inject({
    url: '/api/' + a.shop + '/site',
    headers: { host: db.cfg.url.host },
  })
  assert.equal(traffic(a.id) - before, payload.rawPayload.length)
  await a.call(b.path, undefined, 403)
  const other = uid()
  await a.call('team/' + other, undefined, 403)
  assert.equal(traffic(b.id), second)
  assert(!db.one('SELECT 1 FROM metrics WHERE company=?', other))
  const report = await op.call('control/ops')
  assert.equal(
    report.resources.find((r: { company: string }) => r.company === a.id).traffic,
    traffic(a.id),
  )
  assert(!report.metrics.some((r: { name: string }) => r.name === 'traffic.bytes'))
})

test('Обработка не проходит при блокировке. Ручной повтор сбоя однократен и оставляет след', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    op = await f.owner(),
    { db } = f
  const { id } = await upload(a, 'example.glb', table)
  const fail = async () => {
    throw new Error('Тестовый сбой')
  }
  db.run('UPDATE companies SET blocked=1 WHERE id=?', a.id)
  assert.equal(await processAsset(db, fail), false)
  const state = () => db.value<string>('SELECT state FROM assets WHERE id=?', id)
  assert.equal(state(), 'queued')
  db.run('UPDATE companies SET blocked=0 WHERE id=?', a.id)
  assert.equal(await processAsset(db, fail), true)
  assert.equal(state(), 'failed')
  const path = 'control/retry-media'
  await op.call(path, { ...reason, id }, 428)
  await op.renew()
  const ops = await op.call('control/ops')
  assert.equal(ops.media[0].error, 'Тестовый сбой')
  assert.equal(ops.resources[0].models, 1)
  assert.equal(ops.resources[0].bytes, table.length)
  await op.call(path, { ...reason, id })
  await op.call(path, { ...reason, id }, 409)
  assert.equal(state(), 'queued')
  assert.equal(
    db.value("SELECT count(*) FROM audit WHERE action='jobs.retry-media' AND object=?", id),
    1,
  )
  await processAsset(db)
  assert.equal(state(), 'ready')
  assert.equal(db.value('SELECT confirmed FROM assets WHERE id=?', id), null)
})
test('Контрольный получатель и повтор. Задания прежнего подключения не уходят в новый чат или CRM', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    clerk = await f.register(2),
    { db } = f
  const path = a.path + '/connections'
  const invite = await a.call(a.path + '/invite', { email: clerk.email, role: 'manager' })
  await clerk.call('team/join', invite)
  a.draft.notify = clerk.email
  await a.call(a.path + '/draft', { draft: a.draft, revision: 2 }, 200, {}, 'PUT')
  await a.call(path + '/test', { channel: 'mail' })
  await runJobs(db)
  assert(localInbox(db).some((m) => m.title === 'Проверка Forma' && m.address === clerk.email))
  await a.call(a.path + '/members', { id: clerk.id, action: 'remove' })
  assert.equal((await a.call(a.path)).connections.mail, a.email)
  const cfg = { webhook: 'https://crm.example.test/listener', chat: '-1234567', rotate: false }
  const { secret } = await a.call(path, cfg)
  assert(secret)
  assert.equal((await a.call(path, cfg)).secret, null)
  await clerk.call(path, undefined, 403)
  const jobs = await Promise.all(
    ['webhook', 'telegram'].map((channel) => a.call(path + '/test', { channel })),
  )
  await a.call(path, { ...cfg, chat: '-2345678', webhook: 'https://crm.example.test/other' })
  await runJobs(db)
  for (const j of jobs)
    assert.equal(db.value<string>('SELECT state FROM jobs WHERE id=?', j.id), 'skipped')
  assert(!JSON.stringify(await a.call(path)).includes(secret))
})
test('SMS.RU и Telegram используют тело POST, проверяют приём. Вебхук подписывает исходные байты, время и стабильный ID', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    buyer = f.client(),
    { db } = f
  const d = await saleDraft(a, '+79100002345')
  const ticket = await buyer.call(a.shop + '/request-code', d)
  const path = a.path + '/connections'
  const { secret } = await a.call(path, {
    webhook: 'https://crm.example.test/events',
    chat: '-1234567',
    rotate: true,
  })
  const tg = await a.call(path + '/test', { channel: 'telegram' })
  const sms = uid(),
    token = uid()
  Object.assign(db.cfg, { local: false, sms, telegram: token })
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls++
    assert.equal(init.redirect, 'error')
    assert.equal(init.method, 'POST')
    assert(!url.includes(d.phone.slice(1)))
    if (url === 'https://sms.ru/sms/send') {
      const input = init.body as URLSearchParams
      assert.equal(input.get('to'), d.phone.slice(1))
      assert.equal(input.get('api_id'), sms)
      assert.match(input.get('msg')!, /\b\d{6}\b/)
      return Response.json({ sms: { [d.phone.slice(1)]: { status_code: 100 } } })
    }
    assert.equal(url, 'https://api.telegram.org/bot' + token + '/sendMessage')
    const body = JSON.parse(String(init.body))
    assert.equal(body.chat_id, '-1234567')
    assert.equal(body.protect_content, true)
    assert(!String(init.body).includes(d.phone))
    return Response.json({ ok: true })
  })
  await runJobs(db)
  assert.equal(calls, 2)
  assert.equal(db.value<string>('SELECT state FROM jobs WHERE id=?', tg.id), 'done')
  assert.equal((await buyer.call(a.shop + '/code-status', { id: ticket.id })).state, 'sent')
  const { webhookHeaders } = await import('../server/jobs')
  const { createHmac } = await import('node:crypto')
  const data = JSON.stringify({ id: tg.id, title: 'Проверка подписи' })
  const h = webhookHeaders(secret, data, db.now)
  assert.equal(h['content-length'], Buffer.byteLength(data))
  assert.equal(
    h['X-Forma-Signature'],
    'sha256=' +
      createHmac('sha256', secret)
        .update(h['X-Forma-Time'] + '.' + data)
        .digest('hex'),
  )
  assert.notEqual(h['X-Forma-Signature'], webhookHeaders(secret, data, db.now + 1)['X-Forma-Signature'])
})
