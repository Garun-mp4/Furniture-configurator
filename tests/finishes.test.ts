import test from 'node:test'
import assert from 'node:assert/strict'
import { platform } from './platform-fixture'
import { saleReady } from './requests'
import { normalize } from '../src/core/catalog'
import { finishes } from '../src/core/model'

test('Аналитика считает только отделки из расчёта открытого шкафа', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  const project = await a.project()
  const item = project.items[0]
  project.items[0] = normalize({
    ...item,
    mode: 'none',
    doors: item.doors.map((d) => ({ ...d, mat: 'walnut' })),
  })
  const { quote, signature } = await a.call(a.shop + '/quote', { project })
  const ready = await saleReady(f, a, '+79114441116')
  const result = await f.client().call(a.shop + '/submit', { ...ready, project, signature })
  assert.deepEqual(result.quote, quote)
  const detail = await a.call(a.path + '/leads/' + result.number)
  assert.deepEqual(detail.projects[0].quote, quote)
  const report = await a.call(a.path + '/report')
  assert.equal(report.average, quote.total)
  assert.deepEqual(report.materials, { [finishes[item.body][0]]: 1, [finishes[item.hardware][0]]: 1 })
})
