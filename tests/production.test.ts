import test from 'node:test'
import assert from 'node:assert/strict'
import { platform, type Platform } from './platform-fixture'
import { day, uid } from '../server/config'
import { block, type Draft } from '../src/platform/schema'
import type { Order, Service } from '../src/platform/orderState'
import { decode } from '../server/db'
import { identity } from '../src/platform/calibration'
import { processAsset } from '../server/assetWorker'
import { table, testPhoto, upload } from './media-fixture'
import type { Shop } from './requests'

const op = { confirm: true, reason: 'Проверены материалы и размеры' }
async function purchase(
  f: Platform,
  a: Shop,
  owner: Awaited<ReturnType<Platform['owner']>>,
  type: Service,
  files: string[] = [],
) {
  const company = a.path + '/services'
  const { id } = await a.call(company, {
    type,
    brief: 'Светлая палитра и дуб. Габариты 1400 × 750 × 800 мм',
    files,
    accept: true,
  })
  const url = company + '/' + id,
    admin = 'control/production/' + id
  const get = async () => ((await a.call(company)) as Order[]).find((o) => o.id === id)!
  const amount = 170000
  const seq = (await get()).seq
  const offer = { action: 'offer', ...op, price: amount, due: f.db.now + 8 * day, seq }
  await owner.call(admin, offer, 428)
  await owner.renew()
  await owner.call(admin, offer)
  await a.call(url, { action: 'agree', seq, confirm: true }, 409)
  await a.call(url, { action: 'agree', seq: (await get()).seq, confirm: true })
  const data = { request: uid(), order: id, provider: 'online', policy: 1, amount, accept: true }
  await a.call(a.path + '/billing/pay', { ...data, amount: 42 }, 409)
  const paid = await a.call(a.path + '/billing/pay', data)
  await a.call(url, { action: 'cancel', seq: (await get()).seq, confirm: true }, 409)
  await a.call(a.path + '/billing/local', { id: paid.id, success: true })
  assert.equal((await get()).status, 'paid')
  assert.equal(f.db.company(a.id).paid_once, 0)
  assert.equal((await owner.call('control')).mrr, 0)
  await owner.call(admin, { action: 'start', ...op, seq: (await get()).seq })
  return { id, url, admin, get }
}

test('Дизайн на заказ, отдельная оплата, изменения черновика, правки, шаблон, утверждение и явная публикация', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    who = await f.owner()
  const file = await upload(a, 'Сайт.jpg', await testPhoto())
  await processAsset(f.db)
  await b.call(
    b.path + '/services',
    { type: 'design', brief: 'Индивидуальный сайт для бизнеса', files: [file.id], accept: true },
    404,
  )
  const { id, admin, url, get } = await purchase(f, a, who, 'design', [file.id])
  await b.call(b.path + '/services/' + id, { action: 'agree', confirm: true, seq: 1 }, 404)
  await a.call(admin, undefined, 401)
  const working = await who.call(admin)
  assert.equal(working.draft.tariff, null)
  assert.equal(working.draft.products[0].price, null)
  assert.equal(working.draft.products[0].cost, null)
  const design = working.draft as Draft
  design.phone = b.phone
  design.name = 'Мастерская'
  design.blocks.push({ ...block('atelier'), title: 'Особая серия', media: file.id })
  async function send(base: number) {
    const v = await who.call(admin + '/version', {
      seq: (await get()).seq,
      base,
      data: { type: 'design', theme: 'atelier', style: design },
    })
    assert.equal((await get()).url, undefined)
    await who.call(admin, { action: 'deliver', ...op, seq: v.seq, version: v.id })
    const row = await get()
    const preview = await f.client().call('preview', { key: row.url!.split('#')[1] })
    assert.equal(preview.name, 'Мастерская')
    assert.equal(preview.phone, a.phone)
    assert.equal(preview.theme, 'atelier')
    assert.equal(preview.accepting, false)
    assert.equal((await a.site()).theme, 'forma')
    return { action: 'approve', version: row.version, seq: row.seq, confirm: true }
  }
  const first = await send(2)
  const key = (await get()).url!.split('#')[1]
  a.draft.address = 'Изменение во время согласования'
  await a.call(a.path + '/draft', { draft: a.draft, revision: 2 }, 200, {}, 'PUT')
  await a.call(url, first, 409)
  await a.call(url, { ...first, action: 'revise', feedback: 'Уточните цвета' })
  await f.client().call('preview', { key }, 410)
  const vote = await send(3)
  await a.call(url, vote)
  await a.call(url, vote, 409)
  const approved = (await a.call(a.path)).draft
  assert.equal(approved.address, a.draft.address)
  assert.equal(approved.products[0].price, 13500)
  assert.equal(approved.name, design.name)
  assert.equal((await a.site()).theme, 'forma')
  await a.call(a.path + '/site', { revision: 4, action: 'contacts' })
  assert.equal((await get()).status, 'approved')
  await a.call(a.path + '/site', { revision: 4, action: 'publish' })
  assert.equal((await a.site()).theme, 'atelier')
  assert.equal((await b.site()).theme, 'forma')
  assert.equal((await get()).status, 'done')
  assert.equal((await who.call(admin)).versions.length, 2)
  assert.equal(f.db.value('SELECT count(*) FROM quota'), 0)
})
test('Модель по чертежу скрыта до согласования. Доступ защищён заказом, подтверждение создаёт черновик товара', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    owner = await f.owner()
  const { url, admin, get } = await purchase(f, a, owner, 'model')
  const { id } = await owner.call(admin + '/assets', table, 200, {
    'x-rights': 'yes',
    'x-file': 'new.glb',
    'content-type': 'application/octet-stream',
  })
  await processAsset(f.db)
  const next = async () =>
    owner.call(admin + '/version', {
      base: 2,
      seq: (await get()).seq,
      data: { type: 'model', name: 'Обеденный стол', asset: id, template: 'glb' },
    })
  await owner.call(
    admin + '/version',
    {
      base: 2,
      seq: (await get()).seq,
      data: { type: 'model', name: 'Стол', asset: id, template: 'glb' },
    },
    422,
  )
  await owner.call(admin + '/assets/' + id, {
    action: 'confirm',
    accept: true,
    calibration: identity,
    expected: [1400, 750, 800],
  })
  await processAsset(f.db)
  assert.equal((await a.call(a.path + '/assets')).length, 0)
  await a.call(a.path + '/media/' + id + '/web', undefined, 404)
  const v = await next()
  await owner.call(admin, { ...op, action: 'deliver', seq: v.seq, version: v.id })
  const row = await get()
  const preview = await f.client().call('preview', { key: row.url!.split('#')[1] })
  assert.equal(preview.products[0].asset, id)
  assert.equal(preview.products.length, 1)
  assert.equal(preview.products[0].base, null)
  const decision = { seq: row.seq, action: 'approve', confirm: true, version: v.id }
  f.tick(8 * day)
  await a.call(url, decision, 409)
  await a.call(url, { ...decision, action: 'link' })
  await a.call(url, decision)
  assert.equal((await a.call(a.path + '/assets')).length, 1)
  const newSite = decode<Draft>(f.db.company(a.id).draft)
  assert.equal(newSite.products[1].status, 'draft')
  assert.equal((await a.site()).products.length, 1)
  newSite.products[1].status = 'available'
  newSite.products[1].priceMode = 'fixed'
  newSite.products[1].price = 57000
  await a.call(a.path + '/draft', { draft: newSite, revision: 3 }, 200, {}, 'PUT')
  await a.call(a.path + '/site', { action: 'publish', revision: 4 })
  assert.equal((await get()).status, 'done')
  assert.equal((await a.site()).products[1].asset, id)
})

test('Прайс содержит независимые версии. Восстановление не меняет чужую компанию, контакты или действующую публикацию', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    clerk = await f.register(3)
  const root = a.path + '/catalogs',
    restore = root + '/restore'
  await clerk.call(
    'team/join',
    await a.call(a.path + '/invite', { email: clerk.email, role: 'manager' }),
  )
  const previous = await a.call(root + '/2')
  assert.equal(previous.products[0].price, 13500)
  assert.equal((await b.call(b.path + '/catalogs/2')).products[0].price, 27000)
  assert.equal(previous.phone, undefined)
  await b.call(root + '/2', undefined, 403)
  await clerk.call(root, undefined, 403)
  await clerk.call(root + '/2', undefined, 403)
  await clerk.call(restore, { revision: 2, version: 2, confirm: true }, 403)
  const d = a.draft
  d.products[0].price = 42000
  d.products[0].cost = 12345
  d.assembly = 1000
  d.delivery = 1200
  d.address = 'Улица фабрики, д. 4'
  await a.call(a.path + '/draft', { draft: d, revision: 2 }, 200, {}, 'PUT')
  await a.call(a.path + '/site', { action: 'publish', revision: 3 })
  assert(!JSON.stringify(await a.site()).includes('12345'))
  d.address += 'Б'
  await a.call(a.path + '/draft', { draft: d, revision: 3 }, 200, {}, 'PUT')
  assert.deepEqual(
    (await a.call(root)).map((r: { revision: number }) => r.revision),
    [3, 2, 1],
  )
  await a.call(restore, { revision: 3, version: 2, confirm: true }, 409)
  await a.call(restore, { revision: 4, version: 2, confirm: true })
  const restored = (await a.call(a.path)).draft
  assert.equal(restored.address, d.address)
  assert.equal(restored.delivery, 0)
  assert.equal(restored.products[0].price, 13500)
  assert.equal((await a.call(root + '/3')).products[0].cost, 12345)
  assert.equal((await a.site()).products[0].base, 42000)
  assert.equal((await b.site()).products[0].base, 27000)
  assert.equal(f.db.value('SELECT count(*) FROM catalogs WHERE company=?', a.id), 4)
})
