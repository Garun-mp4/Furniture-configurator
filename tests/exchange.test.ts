import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { comparison, template } from '../src/platform/catalogCsv'
import { platform } from './platform-fixture'
test('В4 · повтор, ручная сверка существующего SKU, границы и единицы', () => {
  assert.equal(readFileSync('docs/catalog-example.csv', 'utf8').replaceAll('\r', ''), template)
  const first = comparison(template, [], [])
  assert.deepEqual(first.errors, [])
  const p = first.products
  assert.equal(p[0].status, 'draft')
  assert.deepEqual(comparison(template, p, []).changes, [])
  const updated = comparison(
    template.replace('48000', '51000').replace('mm;1800;2400;600', 'cm;180;240;60'),
    p,
    [],
  )
  assert.equal(updated.products[0].id, p[0].id)
  assert.equal(updated.products[0].price, 51000)
  assert.equal(p[0].price, 48000)
  assert.equal(updated.products[0].w.value, 1800)
  for (const line of [
    template.replace('swing', 'desk'),
    template.replace('A-01', 'A-02').replace('D02:ash:', 'D04:ash:').replace('D01:sand:', 'd02:sand:'),
    template.replace('mm;1800', 'in;1800'),
    template.replace('D02:ash:', 'D02:ash:missing'),
    template + template.split('\n')[1],
    template.replace('1800', '18000'),
  ])
    assert(comparison(line, p, []).errors.length)
})
test('В2 · пробная карточка из пустого бизнеса, право менеджера и отсутствие побочных эффектов', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1, false)
  await a.verify()
  const m = await f.register(2)
  await m.call('team/join', await a.call(a.path + '/invite', { email: m.email, role: 'manager' }))
  const p = comparison(template, [], []).products[0]
  const url = a.path + '/rehearsal'
  await a.call(a.path + '/draft', { draft: { ...a.draft, products: [] }, revision: 2 }, 200, {}, 'PUT')
  await a.call(a.path + '/draft', { draft: { ...a.draft, products: [p] }, revision: 3 }, 200, {}, 'PUT')
  const counts = () =>
    ['quota', 'leads', 'events', 'jobs', 'projects'].map((k) => f.db.value('SELECT count(*) FROM ' + k))
  const before = counts(),
    data = { id: p.id, revision: 4 }
  await m.call(url, { step: 'sent', ...data }, 403)
  await a.call(url, { step: 'sent', ...data }, 409)
  await a.call(url, { step: 'price', ...data })
  await a.call(url, { step: 'sent', ...data })
  assert.equal((await m.call(url)).payload.quote.total, 48000)
  await m.call(url, { step: 'opened', ...data })
  assert.equal((await a.call(url)).step, 'opened')
  assert.deepEqual(counts(), before)
})
