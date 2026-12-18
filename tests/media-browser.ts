import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { chromium, type Page } from 'playwright'
import { unzipSync, strFromU8 } from 'fflate'
import { platform, secret } from './platform-fixture'
import { processAsset } from '../server/assetWorker'
import { testMovie, testPhoto, upload, publishDraft } from './media-fixture'
import { decode } from '../server/db'
import type { Draft } from '../src/platform/schema'
import { validateBytes } from 'gltf-validator'

const root = 'artifacts/saas',
  origin = 'http://127.0.0.1:3190'
mkdirSync(root, { recursive: true })
const f = await platform(':memory:', origin)
const a = await f.company(1)
await f.app.listen({ host: '127.0.0.1', port: 3190 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, reducedMotion: 'reduce' })
const errors: string[] = []
function listen(p: Page) {
  p.setDefaultTimeout(10500)
  p.on('dialog', (d) => d.accept())
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message, e.stack?.slice(0, 320))
  })
  p.on('response', (r) => {
    if (r.status() >= 400 && r.status() !== 401)
      console.log('HTTP', r.status(), new URL(r.url()).pathname.slice(0, 65))
  })
}
listen(page)
const button = (name: string, p = page) => p.getByRole('button', { name, exact: true })
const click = (name: string, p = page) => button(name, p).first().click()
const field = (name: string, p = page) => p.getByLabel(name, { exact: true })
const shot = async (name: string, p = page) => {
  await p.screenshot({ path: root + '/' + name + '.png' })
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Горизонтальный скролл ' + name,
  )
}
try {
  await page.goto(origin + '/app')
  await field('Электронная почта').fill(a.email)
  await field('Пароль').fill(secret)
  await click('Войти')
  await click('Пропустить')
  await click('Медиа и 3D')
  const example = await page.request.get(origin + '/forma-table.glb')
  assert.equal(example.status(), 200)
  assert.equal((await validateBytes(await example.body())).issues.numErrors, 0)
  assert((await (await page.request.get(origin + '/artist.txt')).text()).includes('1400 × 750'))
  await field('Файл с устройства').setInputFiles('public/forma-table.glb')
  await page.getByLabel(/Подтверждаю права/).check()
  await click('Загрузить файл')
  await page.getByText('В очереди', { exact: true }).waitFor()
  await processAsset(f.db)
  await click('Настроить модель')
  const canvas = page.locator('canvas[data-model=ready]')
  await canvas.waitFor()
  const modal = page.getByRole('dialog')
  assert((await modal.innerText()).includes('1400 мм'))
  await click('Фасад +90°')
  assert.equal(await modal.locator('.pf-measure b').first().innerText(), '800 мм')
  await field('Высота по чертежу, мм').fill('900')
  await click('Масштаб по размеру · Высота')
  assert((await modal.innerText()).includes('1680 мм'))
  await click('Сбросить поправки')
  await canvas.click({ position: { x: 230, y: 125 } })
  assert.equal(await field('Выделить материал').inputValue(), '0', 'click tabletop')
  await click('Примерить · Орех')
  await click('Отменить все замены')
  await shot('calibration')
  await click('Экран 360')
  await page.setViewportSize({ width: 360, height: 740 })
  await shot('calibration-360')
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.getByLabel(/Проверил габариты/).check()
  await click('Подтвердить размеры')
  await page.getByText('В очереди', { exact: true }).waitFor()
  await processAsset(f.db)
  await button('Смотреть в 3D').waitFor()
  await shot('media')
  await click('Создать товар')
  await field('Название товара').fill('Стол Сфера')
  await field('Артикул').fill('S-1400')
  await field('Цена, ₽').fill('26800')
  await field('Орех · ₽').fill('1800')
  await canvas.waitFor()
  await page.getByLabel('Разрешить замену отделки').check()
  await click('Примерить · Орех')
  await shot('material')
  await click('Сделать доступным')
  await page.getByText('Товар готов к публикации').waitFor()
  const d = decode<Draft>(f.db.company(a.id).draft)
  const prod = d.products.find((p) => p.sku === 'S-1400')!
  assert.equal(prod.slots[0].index, 0)
  await click('Дизайн сайта')
  await page.locator('.pf-fold > summary').filter({ hasText: 'Изделие' }).click()
  await page.getByLabel('Основное изделие').selectOption(prod.id)
  await click('Опубликовать')
  await (await import('./review-browser')).reviewPrices(page)
  await page.getByText('Состояние сайта обновлено').waitFor()
  const publicPage = origin + '/s/' + a.slug
  await page.goto(publicPage)
  const hero = page.locator('[data-kind=hero]')
  await hero.locator('canvas[style*="opacity: 1"]').waitFor()
  await hero.getByRole('button', { name: 'Орех', exact: true }).click()
  await hero.getByText('28 600 ₽').waitFor()
  await shot('table-hero')
  await hero.getByRole('link', { name: 'Рассчитать в 3D' }).click()
  await click('Пропустить')
  const scene = page.locator('canvas[data-assets=ready]')
  await scene.waitFor()
  await click('Добавить в комнату')
  await scene.waitFor()
  await page.getByText('28 600 ₽', { exact: false }).first().waitFor()
  await shot('table-editor')
  await click('Вид сверху')
  await page.waitForFunction(
    () => document.querySelector('[aria-label="Вид сверху"]')?.getAttribute('aria-pressed') === 'true',
  )
  await shot('table-plan')
  await click('Перспектива')
  await click('Сохранить проект')
  const downloading = page.waitForEvent('download')
  await click('Скачать проект')
  const dest = root + '/table.zip'
  await (await downloading).saveAs(dest)
  const files = unzipSync(readFileSync(dest))
  assert.deepEqual(Object.keys(files).sort(), [
    '3d-reverse.png',
    '3d.png',
    'plan.png',
    'project.json',
    'specification.txt',
  ])
  for (const name of ['3d.png', '3d-reverse.png', 'plan.png']) {
    assert(files[name].length > 12000)
    writeFileSync(root + '/table-' + name, files[name])
  }
  const doc = JSON.parse(strFromU8(files['project.json']))
  assert.equal(doc.items[0].slots[0], 'walnut')
  assert.equal(doc.items[0].y, 0)
  assert.equal(doc.items[0].asset, prod.asset)
  assert.equal(doc.items[0].w, 1400)
  await page.goto(publicPage + '/edit')
  await click('Проект')
  await page.locator('input[type=file]').setInputFiles(dest)
  await scene.waitFor()
  await page.getByText('28 600 ₽', { exact: false }).first().waitFor()
  await shot('table-reopened')
  console.log(
    'PASS model upload, calibration, finish selection, storefront, editor, snapshots and ZIP reimport',
  )
  assert.deepEqual(errors, [])
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-1800))
  await page.screenshot({ path: root + '/failed-media.png' })
  throw e
} finally {
  await browser.close()
  await f.close()
}
