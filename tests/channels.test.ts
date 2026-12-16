import test from 'node:test'
import assert from 'node:assert/strict'
import { platform } from './platform-fixture'
import { newWidget, startingSite } from '../src/platform/schema'
import { saleDraft } from './requests'
import { uid } from '../server/config'

test('Отдельная публикация конфигуратора закрывает страницы, исключает черновики и поддерживает откат', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  const original = await a.site()
  const draft = a.draft
  draft.publishPage = false
  draft.pages = [{ id: 'secret', title: 'Проект лендинга', body: '' }]
  draft.blocks[0].title = 'Закрыто до презентации'
  draft.blocks[0].products = [uid()]
  draft.description = 'Закрыто до презентации'
  const widget = newWidget(true),
    hidden = newWidget()
  hidden.enabled = false
  hidden.name = 'Секрет'
  hidden.blocks[0].products = [uid()]
  widget.blocks.push({ ...newWidget().blocks[0], hidden: true, title: 'Секрет' })
  draft.widgets = [widget, hidden]
  draft.embeds = ['https://store.example.test']
  const update = (revision: number) => a.call(a.path + '/draft', { draft, revision }, 200, {}, 'PUT')
  await update(2)
  await a.call(a.path + '/site', { action: 'preview', revision: 3, previewTarget: 'site' }, 422)
  const preview = await a.call(a.path + '/site', {
    action: 'preview',
    revision: 3,
    previewTarget: 'widget-' + widget.id,
  })
  assert.equal((await a.call('preview', { key: preview.url.split('#')[1] })).widgets[0].blocks.length, 2)
  await a.call(a.path + '/site', { action: 'publish', revision: 3 })
  const result = await a.site()
  assert.equal(result.widgets?.length, 1)
  assert.equal(result.widgets![0].id, widget.id)
  assert.equal(result.blocks.length, 0)
  assert.equal(result.pages.length, 0)
  assert(!/Секрет|Закрыто до презентации|Проект лендинга/.test(JSON.stringify(result)))
  assert.equal((await a.call(a.path)).draft.blocks[0].title, draft.blocks[0].title)
  assert.equal((await a.call(a.path)).company.pageLive, false)
  const root = '/s/' + a.slug
  const get = (url: string) => f.app.inject({ url, headers: { host: f.db.cfg.url.host } })
  assert.equal((await get(root)).headers.location, f.db.cfg.url.origin + root + '/edit')
  assert.equal((await get(root + '/page/secret')).statusCode, 404)
  assert.equal((await get(root + '/privacy')).statusCode, 200)
  assert(!(await get('/sitemap.xml')).body.includes(a.slug))
  widget.blocks[0].products = [uid()]
  await update(3)
  await a.call(a.path + '/site', { action: 'publish', revision: 4 }, 422)
  widget.blocks[0].products = []
  widget.blocks[0].title = 'Изменённый заголовок'
  await update(4)
  assert.notEqual((await a.site()).widgets![0].blocks[0].title, 'Изменённый заголовок')
  await a.call(a.path + '/site', { action: 'publish', revision: 5 })
  assert.equal((await a.site()).widgets![0].blocks[0].title, 'Изменённый заголовок')
  await a.call(a.path + '/site', { action: 'rollback', source: original.release, revision: 5 })
  assert.equal((await a.call(a.path)).company.pageLive, true)
})
test('При регистрации можно выбрать 3D-виджет без сайта, примеры товаров остаются в приватном просмотре', async (t) => {
  const f = await platform()
  t.after(f.close)
  const who = await f.register(1)
  const { id } = await who.call('team/create', {
    name: 'Мастерская',
    slug: 'studio',
    launch: 'widget',
    policy: f.db.terms().id,
    accept: true,
  })
  const path = 'team/' + id
  const { draft } = await who.call(path)
  assert.equal(draft.publishPage, false)
  assert.equal(draft.launch, 'widget')
  const target = 'widget-' + draft.widgets[0].id
  const result = await who.call(path + '/site', {
    action: 'preview',
    revision: 1,
    previewTarget: target,
  })
  const view = await who.call('preview', { key: result.url.split('#')[1] })
  assert.equal(view.examples, true)
  assert.equal(view.accepting, false)
  assert.equal(view.products.length, 3)
  assert.equal((await who.call(path)).draft.products.length, 0)
  await who.call(path + '/site', { action: 'publish', revision: 1 }, 422)
  assert.equal(startingSite('a', 'b', 'link').publishPage, false)
})
test('Канал заявки и фактическая сумма оплаченного заказа попадают в отчёт независимо от сметы', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  const buyer = f.client()
  const draft = await saleDraft(a, '+79250001723')
  const track = { ...draft.track, source: 'widget' }
  for (const kind of ['visit', 'interact', 'interact', 'editor'])
    await buyer.call(a.shop + '/event', { track, kind, product: a.draft.products[0].id })
  const { id } = await buyer.call(a.shop + '/request-code', { ...draft, track })
  const { proof } = await buyer.call(a.shop + '/verify', {
    id,
    code: await f.code(id),
    phone: draft.phone,
  })
  const { number } = await buyer.call(a.shop + '/submit', {
    ...draft,
    proof,
    send: true,
    request: uid(),
  })
  const path = a.path + '/leads/' + number
  const lead = await a.call(path)
  assert.equal(lead.source, 'widget')
  const deal = { stage: 'paid', manager: null, next: null, updated: lead.updated, sale: 43210 }
  await a.call(path, { ...deal, sale: -1 }, 422)
  await a.call(path, deal)
  const report = await a.call(a.path + '/report?source=widget')
  assert.equal(report.average, 13500)
  assert.equal(report.sales, 43210)
  assert.equal(report.orders, 1)
  assert.equal(report.totals.interact, 1)
  assert.equal(report.sources[0].sales, 43210)
  assert.equal((await a.call(a.path + '/report?source=button')).sales, 0)
  await a.call(path, { ...deal, updated: (await a.call(path)).updated, stage: 'estimate' })
  assert.equal((await a.call(a.path + '/report')).sales, 0)
})
