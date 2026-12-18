import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { platform, secret } from './platform-fixture'
import { processAsset } from '../server/assetWorker'
import { prepareShowcase } from '../src/platform/showcase'
import { mkdirSync } from 'node:fs'
import sharp from 'sharp'

const origin = 'http://127.0.0.1:3238'
const f = await platform(':memory:', origin)
const shop = await f.company(1)
const plan = prepareShowcase(shop.draft)
await shop.call(
  shop.path + '/draft',
  { draft: { ...shop.draft, ...plan.patch, blocks: plan.blocks }, revision: 2 },
  200,
  {},
  'PUT',
)
await f.app.listen({ host: '127.0.0.1', port: 3238 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const p = await browser.newPage({ viewport: { width: 1540, height: 940 }, reducedMotion: 'reduce' })
p.setDefaultTimeout(7500)
const errors: string[] = []
p.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => p.getByRole('button', { name, exact: true })
const canvas = p.frameLocator('iframe[title="Макет витрины"]')
mkdirSync('artifacts/saas', { recursive: true })
const shot = (name: string) => p.screenshot({ path: 'artifacts/saas/inline-' + name + '.png' })
const press = async (selector: string) => {
  console.log('press', selector)
  const node = canvas.locator(selector).first()
  await node.waitFor()
  await node.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await node.click({ force: true })
}
async function edit(selector: string, value: string) {
  await press(selector)
  const input = canvas.locator('.pf-inline-copy')
  await input.fill(value)
  await input.press('Enter')
  assert((await canvas.locator(selector).first().textContent())?.includes(value))
}
try {
  await p.goto(origin + '/app?company=' + shop.id + '&tab=site')
  await p.getByLabel('Электронная почта').fill(shop.email)
  await p.getByLabel('Пароль', { exact: true }).fill(secret)
  await button('Войти').click()
  await edit('.pitch h1', 'Шкафы на заказ')
  assert.equal(await p.getByLabel('Заголовок секции').inputValue(), 'Шкафы на заказ')
  await edit('.pitch p', 'Для дома и офиса')
  await edit('.pitch .actions .primary', 'Собрать в 3D')
  await edit('.pitch .actions .more', 'Модели')
  await press('.pitch .primary svg')
  await button('Загрузить или выбрать из библиотеки').click()
  const buffer = await sharp({ create: { width: 200, height: 160, channels: 4, background: '#ffcc11' } })
    .png()
    .toBuffer()
  await p
    .getByLabel('Файл с устройства')
    .setInputFiles({ name: 'mark.png', mimeType: 'image/png', buffer })
  await button('Обрезать и изменить размер').click()
  await button('1:1').click()
  await p.getByLabel('Масштаб фото').fill('1.5')
  await button('Применить обрезку').click()
  await p.getByText('mark-crop.webp', { exact: false }).first().waitFor()
  await p.getByLabel('Подтверждаю права').check()
  const uploaded = p.waitForResponse(
    (r) => r.url().endsWith('/assets') && r.request().method() === 'POST',
  )
  await button('Загрузить и применить').click()
  assert.equal((await uploaded).status(), 200)
  await processAsset(f.db)
  await button('Заменить или обрезать').waitFor()
  await p.getByLabel('Размер иконки').fill('34')
  await shot('icon')
  await button('Применить').click()
  const icon = canvas.locator('.pitch .pf-button-icon')
  await icon.waitFor()
  assert.equal(await icon.evaluate((n) => n.getBoundingClientRect().width), 34)
  await press('.collection [data-card=group2] .product-photo img')
  await canvas.getByLabel('Заменить фото карточки').waitFor()
  await canvas.getByLabel('Изменить подпись карточки').click()
  await canvas.locator('.pf-inline-copy').fill('Столы для офиса')
  await canvas.locator('.pf-inline-copy').press('Enter')
  assert.equal(await p.getByLabel('Название на сайте').inputValue(), 'Столы для офиса')
  await press('.collection [data-card=group2] .product-photo img')
  await p.getByText('Фото из макетов', { exact: true }).click()
  await button('Гостиная').click()
  await shot('card')
  assert.equal(
    await canvas.locator('[data-card=group2] .product-photo img').getAttribute('src'),
    '/interiors/living.webp',
  )
  await button('Отменить правку').click()
  assert.equal(
    await canvas.locator('[data-card=group2] .product-photo img').getAttribute('src'),
    '/interiors/desk.webp',
  )
  await button('Повторить правку').click()
  await canvas
    .locator('.trial')
    .evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await canvas.locator('.trial-image.ready').waitFor()
  await shot('trial')
  await edit('.trial .trial-cost a', 'Продолжить в 3D')
  await press('.ideas .switcher button:nth-child(2)')
  await canvas.locator('.scene-caption h3').filter({ hasText: 'Спальня' }).waitFor()
  await edit('.scene-caption h3', 'Моя спальня')
  await press('.guide > div:nth-child(2) button')
  await edit('.guide > div:nth-child(2) .answer p', 'Вместе выберем материалы.')
  await edit('.faq summary', 'Можно заказать замер?')
  await edit('.faq details p', 'Да, позвоните нам.')
  await edit('.bottom h2', 'Обсудим детали')
  await edit('header .pf-shop-brand', 'Фабрика 101')
  await edit('header nav a', 'Коллекции')
  await edit('header .pf-btn', 'Написать')
  await press('header .pf-btn svg')
  await button('Телефон').last().click()
  await button('Применить').click()
  await canvas.locator('header .lucide-phone').waitFor()
  await p.getByRole('button', { name: 'Телефон', exact: true }).first().click()
  await edit('.pitch p', 'Для дома и офиса в вашем городе')
  await press('.pitch .actions .primary')
  await shot('phone')
  await canvas.locator('.pf-inline-copy').press('Escape')
  await edit('.collection [data-card=group0] strong', 'Шкафы на заказ')
  await canvas.getByLabel('Заменить фото карточки').click()
  await p.getByRole('dialog', { name: 'Фото карточки' }).getByRole('button', { name: 'Закрыть' }).click()
  await button('Компьютер').click()
  await p.getByText('Черновик сохранён', { exact: true }).first().waitFor()
  await p.reload()
  await icon.waitFor()
  p.once('dialog', (dialog) => dialog.accept())
  await button('Опубликовать').click()
  await (await import('./review-browser')).reviewPrices(p)
  await p.getByText('Состояние сайта обновлено').waitFor()
  await p.goto(origin + '/s/' + shop.slug)
  const published = p.locator('.hero .primary img')
  await published.evaluate((el: HTMLImageElement) => el.decode())
  assert.equal(await published.evaluate((n) => n.getBoundingClientRect().width), 34)
  assert.equal(
    await p.locator('[data-card=group2] .product-photo img').getAttribute('src'),
    '/interiors/living.webp',
  )
  assert.match(await p.locator('header').innerText(), /Коллекции/)
  assert.equal(await p.locator('.pitch h1').innerText(), 'Шкафы на заказ')
  assert.deepEqual(errors, [])
  console.log('PASS inline fields, cards, crop and size, 3D preview, undo, publish')
} catch (e) {
  console.log(errors)
  await shot('failure')
  throw e
} finally {
  await browser.close()
  await f.close()
}
