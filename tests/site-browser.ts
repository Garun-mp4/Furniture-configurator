import assert from 'node:assert/strict'
import { processAsset } from '../server/assetWorker'
import { testPhoto, testMovie } from './media-fixture'
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { platform, secret } from './platform-fixture'
const origin = 'http://127.0.0.1:3188',
  root = 'artifacts/saas'
mkdirSync(root, { recursive: true })
const f = await platform(':memory:', origin)
const a = await f.company(1)
await f.app.listen({ host: '127.0.0.1', port: 3188 })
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
  await page.goto(origin + '/app')
  await page.getByLabel('Электронная почта').fill(a.email)
  await page.getByLabel('Пароль', { exact: true }).fill(secret)
  await click('Войти')
  await click('Пропустить')
  await click('Дизайн сайта')
  await page.getByLabel('Заголовок секции').fill('Мебель для вашего дома')
  const canvas = page.frameLocator('iframe[title="Макет витрины"]')
  await canvas.getByRole('heading', { name: 'Мебель для вашего дома' }).waitFor()
  await click('Телефон')
  await canvas.getByRole('button', { name: 'Изменить блок 2 · Каталог' }).click()
  assert.equal(await page.getByLabel('Заголовок секции').inputValue(), a.draft.blocks[1].title)
  await click('Копировать блок')
  await click('Скрыть блок')
  await canvas.locator('.pf-concealed').waitFor()
  await click('Показать блок')
  await click('Поднять блок')
  await click('Удалить блок')
  await click('Компьютер')
  await canvas.getByRole('button', { name: 'Изменить блок 1 · Первый экран' }).click()
  await click('По центру')
  await click('Добавить вторую кнопку')
  await shot('editing')
  await page.getByLabel('Акцент', { exact: true }).fill('#653320')
  await page.getByLabel('Выделить вторую кнопку').check()
  await page.getByLabel('Первый экран', { exact: true }).selectOption('photo')
  async function put(label: string, name: string, buffer: Buffer, mimeType: string) {
    await click(label)
    await page.getByLabel('Файл с устройства').setInputFiles({ name, mimeType, buffer })
    await page.getByLabel('Подтверждаю права').check()
    const uploaded = page.waitForResponse(
      (r) => r.url().endsWith('/assets') && r.request().method() === 'POST',
    )
    await click('Загрузить файл')
    assert.equal((await uploaded).status(), 200)
    await processAsset(f.db)
    await click(name)
  }
  await put('Изображение', 'cover.jpg', await testPhoto(), 'image/jpeg')
  await canvas.locator('.pf-shop-hero img[src*="/media/"]').waitFor()
  await page.getByLabel('Первый экран', { exact: true }).selectOption('video')
  await put('Видео MP4', 'cover.mp4', testMovie(), 'video/mp4')
  await canvas.locator('.pf-shop-hero video').waitFor()
  await canvas.getByRole('button', { name: 'Добавить после блока 1' }).click()
  await click('Частые вопросы')
  await page.getByLabel('Вопрос', { exact: true }).fill('Как сделать заказ?')
  await page.getByLabel('Ответ', { exact: true }).fill('Сохраните проект и отправьте его на расчёт.')
  await page.getByText('Черновик сохранён').waitFor()
  assert.notEqual((await a.site()).blocks[0].title, 'Мебель для вашего дома')
  await shot('site-builder')
  await page.setViewportSize({ width: 360, height: 740 })
  await shot('site-builder-360')
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.reload()
  await canvas.locator('.pf-shop-hero video').waitFor()
  await click('Предпросмотр')
  const preview = page.frameLocator('iframe[title="Предпросмотр сайта"]')
  await preview.getByRole('heading', { name: 'Мебель для вашего дома' }).waitFor()
  await preview.locator('video').waitFor()
  assert.equal(
    await preview
      .locator('h1')
      .first()
      .evaluate((el) => getComputedStyle(el).textAlign),
    'center',
  )
  const cta = preview.locator('.pf-shop-hero a.pf-primary')
  assert.equal(await cta.innerText(), 'Смотреть каталог')
  assert.equal(await cta.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(101, 51, 32)')
  await cta.click()
  await preview.locator('[data-kind=catalog]').waitFor()
  await page.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).click()
  await click('Опубликовать')
  await page.getByText('Состояние сайта обновлено').waitFor()
  assert.equal((await a.site()).blocks[0].title, 'Мебель для вашего дома')
  const result = await a.site()
  assert.equal(result.blocks[0].mode, 'video')
  assert.equal(result.blocks[1].kind, 'faq')
  assert.equal(result.blocks[0].second?.target, 'catalog')
  await click('Домены и виджет')
  assert.equal(
    await page.locator('.pf-address a').last().getAttribute('href'),
    origin + '/s/' + a.slug + '/edit',
  )
  const parent = 'https://embed.example.test'
  await page.getByLabel('Адрес сайта для встраивания').fill(parent)
  await click('Разрешить в черновике')
  await page.getByText('Дождитесь публикации', { exact: false }).first().waitFor()
  await click('К публикации')
  await click('Опубликовать')
  await page.getByText('Состояние сайта обновлено').waitFor()
  await click('Домены и виджет')
  await click('Виджет')
  await page.getByLabel('Что открыть').selectOption({ index: 1 })
  const html = await page.getByLabel('Фрагмент HTML').inputValue()
  await shot('domains')
  assert(html.includes('data-forma') && html.includes('item=' + a.draft.products[0].id))
  const res = await page.request.get(origin + '/s/' + a.slug + '/embed')
  assert(res.headers()['content-security-policy'].includes("frame-ancestors 'self' " + parent))
  assert(
    !(await page.request.get(origin + '/s/' + a.slug + '/edit'))
      .headers()
      ['content-security-policy'].includes(parent),
  )
  const consumer = await browser.newPage({ viewport: { width: 1260, height: 860 } })
  consumer.setDefaultTimeout(14000)
  consumer.on('pageerror', (e) => errors.push(e.message))
  consumer.on('requestfailed', (r) => console.log('Network', r.url(), r.failure()?.errorText))
  // Route the production-shaped HTTPS origins in-process. Browsers block public-to-loopback frames.
  const source = 'https://forma.example.test'
  f.db.cfg.url = new URL(source)
  await consumer.route(source + '/**', async (route) => {
    const req = route.request(),
      u = new URL(req.url())
    const response = await f.app.inject({
      method: req.method() as 'GET' | 'POST',
      url: u.pathname + u.search,
      headers: { ...req.headers(), host: u.host },
      payload: req.postDataBuffer() ?? undefined,
    })
    await route.fulfill({
      status: response.statusCode,
      headers: Object.fromEntries(Object.entries(response.headers).map(([k, v]) => [k, String(v)])),
      body: response.rawPayload,
    })
  })
  await consumer.route(parent + '/**', (r) =>
    r.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html lang="ru"><body>' + html.replaceAll(origin, source) + '</body></html>',
    }),
  )
  await consumer.goto(parent + '/room')
  await consumer
    .getByText('Конфигуратор подключён')
    .waitFor()
    .catch(async (e) => {
      console.log(
        consumer.frames().map((r) => r.url()),
        (await consumer.locator('body').innerText()).slice(0, 250),
      )
      await consumer.screenshot({ path: root + '/failed-widget.png' })
      throw e
    })
  await consumer.frameLocator('iframe').getByRole('button', { name: 'Пропустить', exact: true }).click()
  await consumer
    .frameLocator('iframe')
    .getByRole('button', { name: 'Добавить в комнату', exact: true })
    .waitFor()
  await consumer.screenshot({ path: root + '/widget.png' })
  assert.equal(f.db.value('SELECT count(*) FROM connections'), 1)
  assert.equal((await consumer.context().cookies()).length, 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS page builder, private mobile preview, publish and opt-in widget on a separate origin without cookies',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(0, 940), errors)
  await page.screenshot({ path: root + '/failed-site.png' })
  throw e
} finally {
  await browser.close()
  await f.close()
}
