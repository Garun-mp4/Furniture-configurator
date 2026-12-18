import assert from 'node:assert/strict'
import test from 'node:test'
import { saleReady } from './requests'
import { summary } from '../src/core/price'
import { normalize } from '../src/core/catalog'
import { generate } from '../src/core/parts'
import { prepareShowcase } from '../src/platform/showcase'
import { area, rates } from '../src/core/tariff'
import { projectFinishes } from '../src/platform/products'
import { platform } from './platform-fixture'

for (const priceMode of ['fixed', 'parts'] as const)
  test('К1 · открытая секция · ' + priceMode, async (t) => {
    const ctx = await platform()
    t.after(ctx.close)
    const a = await ctx.company(1)
    const draft = a.draft
    draft.tariff = { area, rates }
    Object.assign(draft.products[0], { priceMode, extras: { walnut: 5000 } })
    await a.call(a.path + '/draft', { draft, revision: 2 }, 200, {}, 'PUT')
    await a.call(a.path + '/site', { action: 'publish', revision: 3 })
    const project = await a.project()
    const item = project.items[0]
    item.sections[0].open = true
    const parts = generate(item)
    assert(!parts.some((p) => p.mat === 'walnut'))
    const price = async () => (await a.call(a.shop + '/quote', { project })).quote
    const clean = await price()
    assert.equal(clean.total, priceMode === 'fixed' ? 13500 : 84884)
    assert.deepEqual(
      [...projectFinishes({ ...item, asset: 'model', slots: { 0: 'walnut', 1: 'walnut' } })],
      ['walnut'],
    )
    item.doors[0].mat = 'walnut'
    assert.deepEqual(generate(item), parts)
    assert.deepEqual(await price(), clean)
    assert(!projectFinishes(item).has('walnut'))
    const copy = structuredClone(project)
    assert(!summary(copy).split('\n1. ').at(-1)?.includes('Орех'))
    const ready = await saleReady(ctx, a, '+79002223567')
    const { signature } = await a.call(a.shop + '/quote', { project: copy })
    const lead = await ctx.client().call(a.shop + '/submit', { ...ready, project: copy, signature })
    const saved = (await a.call(a.path + '/leads/' + lead.number)).projects[0]
    assert.deepEqual(saved.quote, clean)
    assert.equal((await a.call(a.path + '/report')).materials['Орех'], undefined)
    assert.deepEqual((await a.call(a.shop + '/quote', { project: saved.project })).quote, clean)
    item.sections[0].open = false
    item.doors[1].mat = 'walnut'
    const visible = await price()
    assert.equal(visible.items[0].lines.filter((l: { value: number }) => l.value === 5000).length, 1)
    if (priceMode === 'fixed') assert.equal(visible.total, 18500)
    item.mode = 'none'
    item.front = 'walnut'
    item.sections.forEach((s) => (s.drawers = 0))
    assert(!projectFinishes(item).has('walnut'))
    assert.equal(
      (await price()).items[0].lines.some((l: { value: number }) => l.value === 5000),
      false,
    )
    item.mode = 'slide'
    assert(projectFinishes(JSON.parse(JSON.stringify(item))).has('walnut'))
    project.items = [normalize(item)]
    assert.equal(
      (await price()).items[0].lines.filter((l: { value: number }) => l.value === 5000).length,
      1,
    )
    project.items = copy.items
    assert.deepEqual(await price(), clean)
  })
test('К2 · шаблон без прайса, предпросмотр, подтверждение, смена ставки и откат', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  const d = { ...a.draft, products: [] }
  const { patch, blocks, added } = prepareShowcase(d)
  assert.equal(added.length, 5)
  const draft = { ...d, ...patch, blocks }
  await a.call(a.path + '/draft', { revision: 2, draft }, 200, {}, 'PUT')
  const site = a.path + '/site'
  await a.call(site, { action: 'publish', revision: 3 }, 422)
  assert.equal((await a.site()).products.length, 1)
  await a.call(site, { action: 'preview', revision: 3 })
  const rows = await a.call(site, { action: 'review', revision: 3 })
  assert.equal(rows.length, 5)
  assert(rows.every((r: any) => r.auto && r.example && r.scenes.length && r.samples.length === 3))
  assert(
    rows.every((r: any) => r.details.length > 10 && r.samples.every((x: any) => x.amount > 0)),
    JSON.stringify(rows.map((r: any) => r.samples)),
  )
  const confirmations = rows.map((r: any) => r.key)
  await a.call(site, { action: 'publish', revision: 3, confirmations: confirmations.slice(1) }, 422)
  const { id } = await a.call(site, { action: 'publish', revision: 3, confirmations })
  draft.tariff!.rates.unit += 1
  await a.call(a.path + '/draft', { revision: 3, draft }, 200, {}, 'PUT')
  await a.call(site, { action: 'publish', revision: 4, confirmations }, 422)
  await a.call(site, { action: 'rollback', source: id, revision: 4 })
  assert.equal((await a.site()).products.length, 5)
})
