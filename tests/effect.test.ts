import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DB } from '../server/db'
import { platform } from './platform-fixture'
import { minute, uid } from '../server/config'
import { saleDraft, saleReady } from './requests'
import { server } from '../server/http'
import { forgetLead } from '../server/erasure'

test('К8 В8 · назначение, смена режима, повторная отправка и результаты группы', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  a.draft.experiment = 'form'
  await a.call(a.path + '/draft', { draft: a.draft, revision: 2 }, 200, {}, 'PUT')
  const { id: experiment } = await a.call(a.path + '/site', { action: 'publish', revision: 3 })
  const data = await saleDraft(a, '+79002229991')
  const track = {
    ...data.track,
    experiment,
    actual: 'configurator',
    variant: 'configurator',
    fallback: 'switch-3d',
  }
  const visitor = f.client()
  for (const kind of ['visit', 'editor', 'editor', 'quote'])
    await visitor.call(a.shop + '/event', { track, kind })
  await visitor.call(a.shop + '/event', { track: data.track, kind: 'visit' })
  const { id } = await visitor.call(a.shop + '/request-code', { ...data, track })
  const { proof } = await visitor.call(a.shop + '/verify', {
    phone: data.phone,
    code: await f.code(id),
    id,
  })
  const payload = { ...data, request: uid(), proof, send: true }
  const receipt = await visitor.call(a.shop + '/submit', payload)
  assert.deepEqual(await visitor.call(a.shop + '/submit', payload), receipt)
  const url = a.path + '/leads/' + receipt.number
  const lead = await a.call(url)
  f.tick(15 * minute)
  await a.call(url, {
    updated: lead.updated,
    stage: 'contract',
    manager: null,
    next: null,
    reached: true,
    qualified: true,
    preparation: 23,
    received: 7000,
    margin: -300,
  })
  const costs = { id: randomUUID(), setup: 500, support: 100 }
  for (let i = 0; i < 2; i++) await a.call(a.path + '/costs', costs)
  const r = await a.call(a.path + '/report')
  assert.deepEqual(
    r.variants.map((v: any) => [v.key, v.sessions, v.accepted]),
    [
      ['form', 1, 1],
      ['configurator', 0, 0],
    ],
  )
  assert.equal(r.excluded, 1)
  assert.deepEqual(r.losses, { entered: 1, noQuote: 0, noLead: 0 })
  for (const modes of [['visit'], ['editor', 'quote', 'quote']]) {
    const session = uid()
    for (const kind of modes)
      await visitor.call(a.shop + '/event', { track: { session, projectId: uid() }, kind })
  }
  assert.deepEqual((await a.call(a.path + '/report')).losses, { entered: 3, noQuote: 1, noLead: 1 })
  assert.equal(r.fallback[0].sessions, 1)
  assert.equal(r.outcome.response.median, 15)
  assert.equal(r.outcome.preparation.median, 23)
  assert.equal(r.outcome.stages.contract, 1)
  assert.equal(r.outcome.received.total, 7000)
  assert.equal(r.outcome.margin.total, -300)
  assert.equal(r.sales, 0)
  assert.deepEqual(r.expenses, { setup: 500, support: 100 })
  assert.equal((await a.call(a.path + '/report?from=' + f.db.now)).outcome.leads, 0)
  assert(!JSON.stringify(r).includes(data.phone))
})

test('010 и 011 · копия схемы 009, прежняя цена, ссылки, права и правка после перезапуска', async () => {
  const root = mkdtempSync(join(tmpdir(), 'forma-upgrade-'))
  try {
    const f = await platform(join(root, 'test.sqlite'))
    const cfg = f.db.cfg
    const a = await f.company(1),
      b = await f.company(2)
    const input = await saleReady(f, a, '+79002221488')
    const lead = await f.client().call(a.shop + '/submit', input)
    const base = a.path + '/leads/' + lead.number
    const link = await a.call(base + '/share', { id: lead.project, days: 2 })
    const key = link.url.split('#')[1]
    try {
      // Model a previously published catalog with no approvals and a pre-fix signed total.
      f.db.run(
        "UPDATE releases SET snapshot=json_remove(snapshot,'$.approvals','$.site.included') WHERE company=?",
        a.id,
      )
      f.db.run(
        "UPDATE projects SET quote=json_set(json_remove(quote,'$.pending'),'$.total',18500,'$.items[0].amount',18500,'$.items[0].lines',json(?)) WHERE id=?",
        JSON.stringify([
          { name: 'Изделие', value: 13500 },
          { name: 'Доплата за отделку · Орех', value: 5000 },
        ]),
        lead.project,
      )
      await a.call(a.shop + '/event', { kind: 'editor', track: { session: uid(), projectId: uid() } })
      f.db.sql.exec(
        "DROP TABLE rehearsals;DELETE FROM migrations WHERE name='011-rehearsal.sql';DROP TABLE operating_costs;ALTER TABLE events DROP COLUMN actual;ALTER TABLE events DROP COLUMN fallback;ALTER TABLE events DROP COLUMN experiment;DELETE FROM migrations WHERE name='010-funnel.sql';",
      )
    } finally {
      await f.close()
    }
    const db = new DB(cfg)
    try {
      assert.equal(db.value('SELECT experiment FROM events'), 0)
      assert.equal(db.value('SELECT count(*) FROM operating_costs'), 0)
      assert.equal(db.value('SELECT count(*) FROM rehearsals'), 0)
      assert.equal(db.value('PRAGMA integrity_check'), 'ok')
      const app = await server(db)
      try {
        const call = async (path: string, body?: object, cookie = '', status = 200) => {
          const r = await app.inject({
            url: '/api/' + path,
            method: body ? 'POST' : 'GET',
            headers: { host: cfg.url.host, cookie, 'x-forma': '1' },
            payload: body,
          })
          assert.equal(r.statusCode, status, path)
          return r.json()
        }
        const original = await call('project', { key })
        assert.equal(original.quote.total, 18500)
        assert.equal(original.quote.pending, undefined)
        await call(base, undefined, b.cookie, 403)
        const owner = await call(base, undefined, a.cookie)
        assert.equal(owner.projects[0].quote.total, 18500)
        await call(
          a.path + '/site',
          { action: 'rollback', source: original.quote.release, revision: 2 },
          a.cookie,
          422,
        )
        assert.equal((await call(a.shop + '/site')).release, original.quote.release)
        const copy = await call(
          base + '/version',
          { project: original.project, source: lead.project },
          a.cookie,
        )
        const next = await call(a.path + '/project/' + copy.id, undefined, a.cookie)
        assert.equal(next.quote.total, 13500)
        assert.equal((await call('project', { key })).quote.total, 18500)
        const offer = await call(base + '/share', { id: copy.id, days: 2, offer: true }, a.cookie)
        const offerKey = offer.url.split('#')[1]
        assert.equal((await call('offer', { key: offerKey })).quote.total, 13500)
        db.tx(() => forgetLead(db, a.id, lead.number, a.owner, 'test'))
        await call('offer', { key: offerKey }, '', 410)
        await call('project', { key }, '', 410)
      } finally {
        await app.close()
      }
    } finally {
      db.close()
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
