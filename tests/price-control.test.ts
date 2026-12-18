import test from 'node:test'
import assert from 'node:assert/strict'
import { starter, startingSite, zones, type Showroom } from '../src/platform/schema'
import { normalize } from '../src/core/catalog'
import { productItem, checkItem, roomWith } from '../src/platform/products'
import { quote } from '../server/pricing'
import { area, rates } from '../src/core/tariff'
import { platform } from './platform-fixture'
import { publishDraft } from './media-fixture'
import { saleDraft, saleReady } from './requests'

// Independent worksheet: 2 slab supports 714 x 504 at 3750 + 2 x 510 = 3719 rounded,
// 2400 labour and sand top 600 x 36 at 3250 per 18mm. No percentage surcharge.
// Each test uses its own permitted interval. First ten sit on alternating ends.
const expected = [
  9239, 9629, 10019, 10409, 10799, 11189, 11579, 11969, 12359, 12749, 13139, 13529, 13919, 14309, 14699,
  15089, 15479, 15869, 16259,
]
test('К3 · учебная сверка 19 столов по деталям и 11 шкафов с фиксированной ценой', () => {
  const site = startingSite('Стенд', 'fixture@example.test')
  site.tariff = { area, rates: { ...rates, assembly: 1 } }
  const snapshot = { site, models: {}, theme: 'forma' }
  for (let i = 0; i < 30; i++) {
    const desk = i < 19,
      w = desk ? 800 + 100 * i : 1800 + (i - 19) * 120
    const p = starter(desk ? 'desk' : 'swing')
    p.status = 'available'
    p.priceMode = desk ? 'parts' : 'fixed'
    p.price = 13500
    p.w = {
      min: i < 10 && i % 2 === 0 ? w : p.w.min,
      max: i < 10 && i % 2 === 1 ? w : p.w.max,
      step: 10,
      value: w,
    }
    p.extras = { walnut: 5000 }
    site.products = [p]
    const item = productItem(p, {})
    if (!desk && i % 2 === 0) item.doors[1].mat = 'walnut'
    const project = roomWith({ company: p.id, release: 1 } as Showroom, [item])
    const amount = desk ? expected[i] : i % 2 === 0 ? 18500 : 13500
    assert.equal(quote(project, snapshot, 1).total, amount, String(w))
    assert.equal(quote(JSON.parse(JSON.stringify(project)), snapshot, 1).total, amount)
    assert.throws(() => checkItem(normalize({ ...item, w: w === 2600 ? w - 1 : w + 1 }), p, {}))
    if (desk) {
      for (const hardware of ['glass', 'mirror'] as const)
        assert.throws(() => checkItem({ ...item, hardware }, p, {}), /опор/)
      checkItem({ ...item, hardware: 'glass' }, { ...p, supports: ['glass'] }, {})
    } else {
      assert.throws(
        () => checkItem(item, { ...p, incompatible: [{ body: 'sand', front: 'sand' }] }, {}),
        /несовместимы/,
      )
    }
  }
})

test('К3 П3 · в одной зоне услуги считаются один раз, исключённая территория и старая подпись отклоняются', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    visitor = f.client()
  const url = a.shop + '/quote',
    request = a.shop + '/request-code'
  const single = await a.project()
  const sum = async (project = single) => (await visitor.call(url, { project })).quote
  const old = await saleDraft(a, '+79002221400')
  const included = await sum()
  assert.equal(included.partial, false)
  assert.deepEqual(included.pending, [])
  a.draft.included = []
  a.draft.zones.push({ ...zones[2], exclude: true })
  a.draft.delivery = 1250
  a.draft.serviceTerms = 'Подъём согласуется отдельно'
  await publishDraft(a, 2)
  const partial = await sum()
  assert.equal(partial.total, 14750)
  assert(partial.partial)
  assert.deepEqual(partial.pending, ['assembly'])
  assert.equal(partial.serviceTerms, a.draft.serviceTerms)
  await visitor.call(request, old, 409)
  const valid = await saleDraft(a, old.phone)
  await visitor.call(request, { ...valid, city: zones[2].id }, 422)
  assert.equal(f.db.value('SELECT count(*) FROM quota'), 0)
  a.draft.assembly = 3750
  await publishDraft(a, 3)
  await visitor.call(request, valid, 409)
  const current = await a.site()
  const double = roomWith(current, [
    productItem(current.products[0], {}),
    productItem(current.products[0], {}),
  ])
  assert.equal((await sum(double)).total, 32000)
  const data = await saleReady(f, a, old.phone)
  const receipt = await visitor.call(a.shop + '/submit', data)
  assert.equal(receipt.quote.total, 18500)
  assert(!receipt.quote.partial)
  const card = await a.call(a.path + '/leads/' + receipt.number)
  assert.equal(card.detail.zone, a.draft.zones[0].id)
  assert.deepEqual(card.projects[0].quote, receipt.quote)
})
