import { embedOnHost } from './widget-fixture'
import assert from 'node:assert/strict'
import { starter } from '../src/platform/schema'
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { platform, secret } from './platform-fixture'
const origin = 'http://127.0.0.1:3226',
  root = 'artifacts/saas'
mkdirSync(root, { recursive: true })
const f = await platform(':memory:', origin)
const a = await f.company(1)
a.draft.products.push({ ...starter('desk'), status: 'available', sku: 'ST-2', price: 17000 })
await a.call(a.path + '/draft', { draft: a.draft, revision: 2 }, 200, {}, 'PUT')
await f.app.listen({ host: '127.0.0.1', port: 3226 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, reducedMotion: 'reduce' })
page.setDefaultTimeout(11000)
page.on('dialog', (d) => d.accept())
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
const shot = async (name: string) => {
  await page.screenshot({ path: root + '/' + name + '.png' })
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Горизонтальная прокрутка ' + name,
  )
}
try {
  await page.goto(origin + '/app?tab=domains')
  await page.getByLabel('Электронная почта').fill(a.email)
  await page.getByLabel('Пароль', { exact: true }).fill(secret)
  await click('Войти')
  await page.getByRole('heading', { name: 'Подключение', exact: true }).waitFor()
  await click('Дизайн сайта')

  await page.frameLocator('iframe[title="Макет витрины"]').locator('h1').waitFor()

  const main = page.locator('.pf-main')
  const before = await main.boundingBox()
  await click('Свернуть меню')
  assert((await main.boundingBox())!.width > before!.width + 150)
  await page.getByRole('button', { name: 'Каталог и цены', exact: true }).hover()
  await page.locator('.pf-side-tip').waitFor()
  await shot('compact-menu')
  await page.reload()
  await page.getByRole('button', { name: 'Развернуть меню' }).waitFor()
  await click('Предпросмотр')
  const dialog = page.getByRole('dialog', { name: 'Предпросмотр' })
  const preview = page.frameLocator('iframe[title="Предпросмотр сайта"]')
  await preview.locator('h1').waitFor()
  await preview.locator('.pf-turn button').first().waitFor()
  for (const [device, screen, expected] of [
    ['Компьютер', 1366, 1440],
    ['Планшет', 1024, 768],
    ['Телефон', 1280, 390],
    ['Телефон', 360, 390],
    ['Компьютер', 360, 1440],
  ] as const) {
    await page.setViewportSize({ width: screen, height: 800 })
    await dialog.getByRole('button', { name: device, exact: true }).click()
    await page.waitForFunction(
      (w) =>
        document.querySelector<HTMLIFrameElement>('.pf-viewer iframe')?.contentWindow?.innerWidth === w,
      expected,
    )
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    const frame = await page.locator('.pf-viewer iframe').boundingBox()
    assert(
      frame &&
        frame.x >= -1 &&
        frame.x + frame.width <= screen + 1 &&
        Math.abs(frame.x * 2 + frame.width - screen) < 3,
    )
    assert(await preview.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await shot('review-' + expected + '-' + screen)
  }
  await dialog.getByRole('button', { name: 'Закрыть' }).click()
  await page.setViewportSize({ width: 1440, height: 940 })
  await click('Подключение')
  await click('Развернуть меню')
  await click('3D-виджет')
  await click('Модель и шаги заказа')
  await page.getByLabel('Заголовок секции').fill('Шкаф в вашу прихожую')
  await page.locator('.pf-fold > summary').filter({ hasText: 'Изделие' }).click()
  await page.getByText('Переключение моделей').click()
  await page.getByLabel(/ST-2/).check()
  await page.locator('.pf-studio').scrollIntoViewIfNeeded()
  await shot('widget-builder')
  await click('Предпросмотр виджета')
  await preview.getByRole('heading', { name: 'Шкаф в вашу прихожую' }).waitFor()
  assert.equal(await preview.locator('header,footer').count(), 0)
  await preview.getByLabel('Модель', { exact: true }).selectOption({ index: 1 })
  await preview.getByText(/17.000 ₽/).waitFor()
  await dialog.getByRole('button', { name: 'Закрыть' }).click()
  assert.equal(f.db.value('SELECT count(*) FROM events'), 0)
  const parent = 'https://embed.example.test'
  await page.getByLabel('Адрес сайта для встраивания').fill(parent)
  await click('Разрешить в черновике')
  await page.getByText('Дождитесь публикации', { exact: false }).first().waitFor()
  await page.getByLabel('Публиковать сайт вместе с конфигуратором').uncheck()
  await click('Опубликовать')
  await (await import('./review-browser')).reviewPrices(page)
  await page.getByText('Состояние сайта обновлено').waitFor()
  const html = await page.getByLabel('Фрагмент HTML').inputValue()
  assert(html.includes('widget='))
  assert.equal((await a.site()).blocks.length, 0)
  await click('Кнопка')
  await page.getByLabel('Что открыть').selectOption({ index: 2 })
  assert((await page.getByLabel('Фрагмент HTML').inputValue()).includes(a.draft.products[1].id))
  const file = page.waitForEvent('download')
  await click('Скачать кнопки для всех товаров · CSV')
  assert((await file).suggestedFilename().endsWith('.csv'))
  await click('Ссылка и QR-код')
  const qr = page.waitForEvent('download')
  await click('Скачать QR-код')
  assert((await qr).suggestedFilename().endsWith('.svg'))
  await click('В салоне')
  assert((await page.getByLabel('Прямая ссылка').inputValue()).includes('via=salon'))
  await page.evaluate(() => window.scrollTo(0, 0))
  await shot('salon')
  await page.setViewportSize({ width: 360, height: 740 })
  await shot('salon-360')
  const consumer = await embedOnHost(f, browser, errors, origin, parent, html)
  const child = consumer.frameLocator('iframe')
  await child.getByRole('heading', { name: 'Шкаф в вашу прихожую' }).waitFor()
  await consumer.locator('[data-fallback]').waitFor({ state: 'hidden' })
  await child.locator('.pf-turn button').first().waitFor()
  await child.locator('.pf-swatch').nth(1).click()
  await child.getByRole('slider').press('ArrowRight')
  const width = await child.getByRole('slider').inputValue()
  await child.getByText(/13.500 ₽/).waitFor()
  await consumer.screenshot({ path: root + '/compact-widget.png', fullPage: true })
  await consumer.setViewportSize({ width: 360, height: 740 })
  await consumer.waitForFunction(() => {
    const f = document.querySelector('iframe')!
    return f.clientHeight > 750
  })
  // The host applies the height sent by the widget asynchronously after reflow.
  const [compact] = consumer.mainFrame().childFrames()
  await compact.evaluate(() => document.fonts.ready.then(() => true))
  await compact.waitForFunction(() => {
    const el = document.documentElement
    return (
      el.clientWidth <= 360 && el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1
    )
  })
  await consumer.screenshot({ path: root + '/compact-widget-360.png', fullPage: true })
  const popup = consumer.context().waitForEvent('page')
  await child.getByRole('link', { name: 'Настроить в 3D' }).click()
  const editor = await popup
  await editor.waitForURL(/\/edit\?/)
  const u = new URL(editor.url())
  assert.equal(u.searchParams.get('w'), width)
  assert.equal(u.searchParams.get('finish'), a.draft.products[0].finishes[1])
  assert.equal(u.searchParams.get('via'), 'widget')
  await editor.getByRole('button', { name: 'Пропустить', exact: true }).click()
  await editor.getByRole('button', { name: 'Добавить в комнату', exact: true }).waitFor()
  assert.equal(f.db.value("SELECT count(DISTINCT session) FROM events WHERE source='widget'"), 1)
  assert.equal(
    f.db.value(
      "SELECT count(DISTINCT kind) FROM events WHERE source='widget' AND kind IN ('visit','interact','editor')",
    ),
    3,
  )
  assert.deepEqual(errors, [])
  console.log('PASS channels, responsive preview, sidebar, external widget handoff and analytics')
} catch (e) {
  await page.screenshot({ path: root + '/failed-channels.png' })
  console.log(errors)
  throw e
} finally {
  await browser.close()
  await f.close()
}
