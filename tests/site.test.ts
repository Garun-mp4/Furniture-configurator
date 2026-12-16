import test from 'node:test'
import assert from 'node:assert/strict'
import { platform } from './platform-fixture'
import { block, starter, draftSchema, withCover, interiorUrl } from '../src/platform/schema'
import { activeAssets } from '../server/sites'
import { day, uid } from '../server/config'

test('Фото из макетов не занимают место в библиотеке и не заменяют выбранные фото', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  const { products } = await a.site()
  const hero = { ...block('hero'), layout: 'compact' as const }
  assert.equal(withCover(hero, products).media, 'living')
  assert.equal(withCover({ ...hero, noPhoto: true }, products).media, '')
  assert.equal(withCover({ ...hero, noPhoto: false }, products).media, '')
  assert.equal(withCover(hero, [{ ...products[0], photo: uid() }]).media, '')
  const photo = uid()
  assert.equal(withCover({ ...hero, media: photo }, products).media, photo)
  const draft = {
    ...a.draft,
    blocks: [
      { ...hero, media: 'living' },
      { ...block('story'), media: photo },
    ],
  }
  assert.deepEqual([...activeAssets(draftSchema.parse(draft))], [photo])
  assert.equal(interiorUrl('living'), '/interiors/living.webp')
  for (const media of ['../living', 'https://example.test/x', 'constructor', '__proto__']) {
    assert.equal(interiorUrl(media), '')
    assert(!draftSchema.safeParse({ ...draft, blocks: [{ ...hero, media }] }).success)
  }
  assert(!draftSchema.safeParse({ ...draft, logo: 'living' }).success)
})

test('Секции, скрытые данные, отдельная тема, проверка страниц и сохранение рабочих блоков при откате', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    op = await f.owner()
  const original = await a.site(),
    d = a.draft
  d.blocks.push({ ...block('atelier'), title: 'Только А' })
  await a.call(a.path + '/draft', { draft: d, revision: 2 }, 403, {}, 'PUT')
  await op.renew()
  await op.call('control/manage', {
    company: a.id,
    action: 'atelier',
    reason: 'Одобрен макет',
    confirm: true,
  })
  const p = d.products[0]
  d.blocks.push(
    { ...block('rooms'), products: [p.id] },
    { ...block('story'), hidden: true, title: 'Только в черновике' },
    block('faq'),
  )
  d.pages = [{ id: uid(), title: 'Условия', body: 'Текст компании' }]
  d.labels = { width: 'По ширине', all: 'Все предложения' }
  d.blocks[0].menu = 'На главную'
  await a.call(a.path + '/draft', { draft: d, revision: 2 }, 200, {}, 'PUT')
  const preview = await a.call(a.path + '/site', { revision: 3, action: 'preview' })
  const buyer = f.client()
  const view = await buyer.call('preview', { key: preview.url.split('#')[1] })
  assert.equal(view.theme, 'atelier')
  assert.equal(view.blocks.length, d.blocks.length - 2)
  assert(!JSON.stringify(view).includes('Только в черновике'))
  assert.equal(view.labels.all, 'Все предложения')
  assert.equal(view.accepting, false)
  assert.equal((await a.site()).theme, 'forma')
  await b.call(
    b.path + '/draft',
    { draft: { ...b.draft, blocks: d.blocks }, revision: 2 },
    403,
    {},
    'PUT',
  )
  await a.call(a.path + '/site', { action: 'publish', revision: 3 })
  assert.equal((await a.site()).theme, 'atelier')
  await a.call(a.path + '/site', { action: 'rollback', source: original.release, revision: 3 })
  assert.equal((await a.site()).theme, 'forma')
  f.tick(3 * day)
  await buyer.call('preview', { key: preview.url.split('#')[1] }, 410)
})
test('Отклонены недоступные исполнения, неверные метки, контакты, неоднозначный регион и недействительные ссылки', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    d = a.draft
  d.blocks[0].link = 'не ссылка'
  await a.call(a.path + '/draft', { draft: d, revision: 2 }, 422, {}, 'PUT')
  d.blocks[0].link = ''
  d.zones.push({ ...d.zones[0], id: uid(), city: d.zones[0].city.toLowerCase() })
  d.products[0].variants = [{ id: uid(), sku: 'V', name: 'Один', asset: '', extra: 100, enabled: false }]
  d.blocks.push({
    ...block('rooms'),
    products: [d.products[0].id],
    entries: [{ label: 'Стол', description: '', product: uid(), image: '', x: 10, y: 15 }],
  })
  d.phone = ''
  await a.call(a.path + '/draft', { draft: d, revision: 2 }, 200, {}, 'PUT')
  const { errors } = await a.call(a.path + '/site', { action: 'validate', revision: 3 })
  const messages = JSON.stringify(errors)
  for (const s of ['телефон', 'дважды', 'вариант', 'Метки', 'недоступен'])
    assert(messages.includes(s), s)
  await a.call(a.path + '/site', { revision: 3, action: 'publish' }, 422)
  assert.equal((await a.site()).phone, a.phone)
})
test('Изменение только контактов при исчерпанной квоте или истечении без подмены каталога', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  f.db.run('UPDATE companies SET paid_once=1 WHERE id=?', a.id)
  const d = a.draft
  d.phone = '+79250001133'
  await a.call(a.path + '/draft', { draft: d, revision: 2 }, 200, {}, 'PUT')
  d.products[0].price = 99
  await a.call(a.path + '/draft', { draft: d, revision: 3 }, 423, {}, 'PUT')
  await a.call(a.path + '/site', { revision: 3, action: 'contacts' })
  const site = await a.site()
  assert.equal(site.phone, d.phone)
  assert.equal(site.products[0].base, 13500)
  assert(!site.accepting)
})

test('Проверка ссылок различает недоступную страницу и отказ отвечать на HEAD', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  const { obviousBadUrl, verifyLinks } = await import('../server/links')
  assert(obviousBadUrl(new URL('https://localhost/')))
  a.draft.blocks[0].link = 'https://fabrika.example.test/missing'
  a.draft.blocks[1].link = 'https://fabrika.example.test/check'
  const result = await verifyLinks(f.db, a.id, a.draft, async (url) =>
    url.endsWith('check') ? 'unknown' : 'broken',
  )
  assert.equal(result.errors.length, 1)
  assert.equal(result.warnings.length, 1)
})
test('Вторая кнопка ссылается только на видимый раздел. Произвольные стили не принимаются', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  const draft = a.draft
  const hero = draft.blocks[0]
  const put = (revision: number, status = 200) =>
    a.call(a.path + '/draft', { revision, draft }, status, {}, 'PUT')
  hero.background = 'red;display:none'
  await put(2, 422)
  hero.background = '#eddccb'
  hero.align = 'right'
  hero.second = { label: 'Связаться', target: 'contacts' }
  const contacts = draft.blocks.find((b) => b.kind === 'contacts')!
  contacts.hidden = true
  await put(2)
  await a.call(a.path + '/site', { action: 'publish', revision: 3 }, 422)
  assert.equal((await a.site()).blocks[0].second, undefined)
  contacts.hidden = false
  await put(3)
  await a.call(a.path + '/site', { action: 'publish', revision: 4 })
  const published = (await a.site()).blocks[0]
  assert.equal(published.align, 'right')
  assert.equal(published.background, '#eddccb')
  assert.deepEqual(published.second, hero.second)
})
