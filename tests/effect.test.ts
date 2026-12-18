import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DB } from '../server/db'
import { platform } from './platform-fixture'
import { minute, uid } from '../server/config'
import { saleDraft } from './requests'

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

test('010 · обновление копии схемы 009 с историческим событием', async () => {
  const root = mkdtempSync(join(tmpdir(), 'forma-upgrade-'))
  try {
    const f = await platform(join(root, 'test.sqlite'))
    const cfg = f.db.cfg
    try {
      const a = await f.company(1)
      await a.call(a.shop + '/event', { kind: 'editor', track: { session: uid(), projectId: uid() } })
      f.db.sql.exec(
        "DROP TABLE operating_costs;ALTER TABLE events DROP COLUMN actual;ALTER TABLE events DROP COLUMN fallback;ALTER TABLE events DROP COLUMN experiment;DELETE FROM migrations WHERE name='010-funnel.sql';",
      )
    } finally {
      await f.close()
    }
    const db = new DB(cfg)
    try {
      assert.equal(db.value('SELECT experiment FROM events'), 0)
      assert.equal(db.value('SELECT count(*) FROM operating_costs'), 0)
      assert.equal(db.value('PRAGMA integrity_check'), 'ok')
    } finally {
      db.close()
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
