import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { platform, secret } from './platform-fixture'
import { samples, finishes, rooms } from '../src/rooms'
import { prepareShowcase, showcaseProject, supported } from '../src/platform/showcase'
import { startingSite, draftSchema } from '../src/platform/schema'
import { trialRange } from '../src/core/trial'
import { example } from '../src/core/examples'

const empty = startingSite('Фабрика', 'admin@example.test')
const { blocks, patch } = prepareShowcase(empty)
const d = draftSchema.parse({ ...empty, ...patch, blocks })
assert.deepEqual([d.phone, d.chat, d.email, d.address], ['', '', '', ''])
assert.equal(prepareShowcase(d).added.length, 0)
const testSite = { ...d, company: d.products[0].id, release: 1 }
for (const b of blocks) assert(supported(b, d.products))
assert(
  !supported(
    blocks[0],
    d.products.filter((p) => p.template !== 'chest'),
  ),
)
for (const finish of samples) {
  const scene = showcaseProject(testSite, blocks[0], new URLSearchParams({ finish }))
  assert.equal(scene.name, 'Гостиная · ' + finishes[finish])
  const expected = example(new URLSearchParams({ room: 'living', finish }))!
  assert.deepEqual(
    scene.items.map((i) => [i.sku, i.body, i.front, i.w, i.h, i.d, i.x, i.y, i.z, i.doors]),
    expected.items.map((i) => [i.sku, i.body, i.front, i.w, i.h, i.d, i.x, i.y, i.z, i.doors]),
  )
  for (let width = trialRange.min; width <= trialRange.max; width += trialRange.step)
    assert.equal(
      showcaseProject(testSite, blocks[2], new URLSearchParams({ finish, width: String(width) }))
        .items[0].w,
      width,
    )
}
for (const room of rooms)
  assert.equal(
    showcaseProject(testSite, blocks[3], new URLSearchParams({ scene: room.id })).name,
    room.title + ' · ' + finishes[room.finish],
  )
const origin = 'http://127.0.0.1:3237'
const f = await platform(':memory:', origin)
const fresh = await f.company(2, false)
await fresh.call(fresh.path + '/draft', { draft: d, revision: 2 }, 200, {}, 'PUT')
const emptyLink = await fresh.call(fresh.path + '/site', {
  action: 'preview',
  previewTarget: 'site',
  revision: 3,
})
const shop = await f.company(1)
await f.app.listen({ host: '127.0.0.1', port: 3237 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const p = await browser.newPage({ viewport: { width: 1440, height: 890 }, reducedMotion: 'reduce' })
p.setDefaultTimeout(9000)
const errors: string[] = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('response', (r) => {
  if (r.status() >= 400 && !(r.status() === 401 && r.url() === origin + '/api/team'))
    errors.push(r.status() + ' ' + r.url())
})
const button = (name: string) => p.getByRole('button', { name, exact: true })
const shot = async (name: string) => p.screenshot({ path: 'artifacts/saas/base-' + name + '.png' })
const canvas = p.frameLocator('iframe[title="Макет витрины"]')
const assemble = async () => {
  await button('Собрать базовый сайт').click()
  await button('Собрать в черновике').click()
  await canvas.locator('.hero video').waitFor()
  assert.equal(await canvas.locator('[data-showcase=true]').count(), 7)
}
try {
  await p.goto(emptyLink.url)
  await p.locator('.hero video').waitFor()
  assert.equal(
    await p.locator('a[href^="tel:"],a[href^="mailto:"],a[href*="wa.me"],a[href*="t.me/"]').count(),
    0,
  )
  await p.goto(origin + '/app?company=' + shop.id + '&tab=site')
  await p.getByLabel('Электронная почта').fill(shop.email)
  await p.getByLabel('Пароль', { exact: true }).fill(secret)
  await button('Войти').click()
  await assemble()
  await button('Отменить сборку').click()
  await canvas.locator('.hero video').waitFor({ state: 'detached' })
  await assemble()
  await assemble()
  await p.getByText('Черновик сохранён', { exact: true }).first().waitFor()
  await p.reload()
  await canvas.locator('.hero video').waitFor()
  await shot('builder')
  await button('Предпросмотр').click()
  const preview = p.frameLocator('iframe[title="Предпросмотр сайта"]')
  await preview.locator('.hero').getByRole('button', { name: 'Графит' }).click()
  const link = await preview.locator('.hero .primary').getAttribute('href')
  assert.match(link!, /^\/preview\?.*edit=1.*finish=graphite#.+/)
  const previewQuote = p.waitForResponse(
    (r) =>
      r.url().endsWith('/api/preview') &&
      r.request().method() === 'POST' &&
      r.request().postDataJSON().project?.items?.length === 5,
  )
  await preview.locator('.hero .primary').click()
  assert.equal((await previewQuote).status(), 200)
  await p.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).click()
  assert.equal((await shop.site()).products.length, 1)
  p.once('dialog', (dialog) => dialog.accept())
  await button('Опубликовать').click()
  await (await import('./review-browser')).reviewPrices(p)
  await p.getByText('Состояние сайта обновлено').waitFor()
  const site = await shop.site()
  assert.equal(site.products.length, 5)
  assert.equal(site.products[0].price, 13500)
  assert.equal(site.phone, shop.phone)
  const url = origin + '/s/' + shop.slug
  await p.goto(url)
  await p.locator('.film img.current').waitFor()
  await p.evaluate(() => document.fonts.ready)
  await shot('desktop')
  assert.equal(await p.locator('a[href*="wa.me"],a[href*="t.me/"]').count(), 0)
  await button('Связаться').click()
  assert.equal(await p.locator('dialog a[href^="tel:"]').getAttribute('href'), 'tel:' + shop.phone)
  await button('Закрыть').click()
  await button('Все модели').click()
  assert.equal(await p.locator('.models a').count(), 5)
  await button('Закрыть').click()
  await p.locator('.trial').scrollIntoViewIfNeeded()
  await p.locator('.trial output').filter({ hasText: '₽' }).waitFor()
  await p.locator('.trial input').press('ArrowRight')
  assert.match((await p.locator('.trial .primary').getAttribute('href'))!, /width=2150/)
  await shot('studio')
  await button('Кабинет').click()
  assert.match((await p.locator('.scene-caption a').getAttribute('href'))!, /scene=work/)
  await shot('gallery')
  await p.locator('.bottom').scrollIntoViewIfNeeded()
  await p.locator('.bottom img').evaluate((e: HTMLImageElement) => e.decode())
  await shot('contacts')
  await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  const movie = p.locator('.film video')
  await button('Воспроизвести видео').click()
  await button('Приостановить видео').click()
  assert.match(await movie.evaluate((v: HTMLVideoElement) => v.src), /showroom\.mp4$/)
  for (const [i, finish] of samples.entries()) {
    await movie.evaluate((v: HTMLVideoElement, t) => {
      v.currentTime = t
    }, [1, 6, 8.35, 10.7][i])
    await p.locator('.hero .choice').filter({ hasText: finishes[finish] }).waitFor()
    assert.match(
      (await p.locator('.hero .primary').getAttribute('href'))!,
      new RegExp('finish=' + finish),
    )
  }
  await p.setViewportSize({ width: 390, height: 844 })
  await p.locator('.hero').getByRole('button', { name: 'Кашемир' }).click()
  await shot('mobile')
  for (const width of [320, 360, 412, 768, 1024, 390]) {
    await p.setViewportSize({ width, height: 844 })
    assert(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'overflow ' + width,
    )
  }
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await button('Воспроизвести видео').click()
  await button('Приостановить видео').click()
  assert.match(await movie.evaluate((v: HTMLVideoElement) => v.src), /showroom-mobile\.mp4$/)
  await p.setViewportSize({ width: 1440, height: 890 })
  await p.locator('.hero').getByRole('button', { name: 'Графит' }).click()
  const quote = p.waitForResponse(
    (r) => r.url().endsWith('/quote') && r.request().postDataJSON().project?.items?.length === 5,
  )
  await p.locator('.hero .primary').click()
  const result = await quote
  assert.equal(result.status(), 200)
  const { project } = result.request().postDataJSON()
  assert.equal(project.company, shop.id)
  assert.equal(project.name, 'Гостиная · Графит')
  assert(project.items.every((i: { body: string }) => i.body === 'graphite'))
  await p.goto(origin + '/app?company=' + shop.id + '&tab=setup')
  await p.getByLabel('Чат Telegram или WhatsApp').fill('https://t.me/factory_test')
  await p.getByLabel('Второй мессенджер на сайте').fill('https://wa.me/79000000001')
  await p.getByText('Черновик сохранён', { exact: true }).first().waitFor()
  await p.goto(origin + '/app?company=' + shop.id + '&tab=site')
  await button('Предпросмотр').click()
  await preview.locator('.bottom a[href="https://t.me/factory_test"]').waitFor()
  await preview.locator('.bottom a[href="https://wa.me/79000000001"]').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS base site, draft undo, repeat, preview, publication, mobile video, finish sync and real 3D quote',
  )
} catch (e) {
  await shot('error')
  console.log(errors, (await p.locator('body').innerText()).slice(0, 600))
  throw e
} finally {
  await browser.close()
  await f.close()
}
