import { readyToSkip } from './scene-ready.mjs'
import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
mkdirSync('artifacts', { recursive: true })
const url = process.env.CATALOG_URL || 'http://127.0.0.1:4184/configurator/'
const server = process.env.CATALOG_URL
  ? null
  : await preview({ preview: { host: '127.0.0.1', port: 4184, strictPort: true } })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const p = await browser.newPage({ viewport: { width: 1380, height: 850 } })
p.setDefaultTimeout(7500)
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text())
})
const btn = (name) => p.getByRole('button', { name, exact: true })
const click = (name) => btn(name).click()
const shot = async (n) => {
  await p.waitForTimeout(430)
  await p.screenshot({ path: 'artifacts/catalog-' + n + '.jpg', quality: 90 })
}
const stored = async () => {
  await p.waitForTimeout(460)
  return p.evaluate(() => JSON.parse(localStorage.getItem('mebel:v1:auto')))
}
const cues = () => p.evaluate(() => window.cues)
// Sample the same patch of walnut against the light wall before and after placement.
async function facadeBrightness() {
  await p.waitForTimeout(500)
  const b = await p.locator('.stage').boundingBox()
  const clip = { x: b.x + b.width / 2 - 16, y: b.y + b.height * 0.35, width: 32, height: 32 }
  const sample = await p.screenshot({ clip })
  return p.evaluate(async (data) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + data
    await img.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(img, 0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    return (r + g + b) / 3
  }, sample.toString('base64'))
}
const card = (sku) => p.locator('[data-catalog="' + sku + '"]')
const drag = async (sku, dx = 0, dy = 0) => {
  await card(sku).hover()
  await p.mouse.down()
  const b = await p.locator('.stage').boundingBox()
  await p.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 10 })
  await p.locator('.drag-status').waitFor()
}
try {
  await p.addInitScript(() => {
    window.cues = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.cues.push(Math.round(this.buffer.duration * 1000))
      return start.apply(this, args)
    }
  })
  await p.goto(url + '?profile')
  await readyToSkip(p)
  const original = await stored()
  const total = await p.locator('header .primary').textContent()
  await card('swing').click()
  const width = p.getByRole('spinbutton', { name: 'Ширина', exact: true })
  await width.fill('1920')
  await width.press('Enter')
  await p.locator('.inspector > .seg button').nth(1).click()
  await click('Фасады · Орех')
  await shot('try')
  assert.deepEqual(await stored(), original)
  assert.equal(await p.locator('header .primary').textContent(), total)
  await card('coupe').click()
  assert.equal(await width.inputValue(), '2100')
  await click('Отменить примерку')
  assert.deepEqual(await stored(), original)
  assert.deepEqual(await cues(), [])
  await click('Добавить · Комод')
  await click('Отменить добавление')
  assert.deepEqual(await stored(), original)
  assert.deepEqual(await cues(), [170, 110])
  await click('Проект')
  await p.getByRole('switch', { name: 'Звуки интерфейса' }).click()
  await click('Новый проект')
  await click('Продолжить')
  await click('Мебель')
  await click('Вид сверху')
  await drag('dresser')
  await shot('drag')
  await p.mouse.up()
  const placed = await stored()
  assert.equal(placed.items.length, 1)
  assert(Math.abs(placed.items[0].x) < 5 && Math.abs(placed.items[0].z) < 5)
  await drag('swing')
  await p.locator('.drag-status.invalid').waitFor()
  await shot('collision')
  await p.mouse.up()
  assert.deepEqual(await stored(), placed)
  await drag('bedside', 0, 144)
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await drag('bedside', 0, 144)
  await p.mouse.move(20, 190)
  await p.mouse.up()
  assert.deepEqual(await stored(), placed)
  assert.equal(await p.locator('.inspector.preview').count(), 0)
  await click('Перспектива')
  await p.waitForTimeout(450)
  await drag('bedside', 120, 0)
  await shot('three')
  assert.equal(await p.locator('.drag-status.invalid').count(), 0)
  await p.mouse.up()
  assert.equal((await stored()).items.length, 2)
  await card('swing').click()
  await width.fill('1600')
  await width.press('Enter')
  await p.locator('.inspector > .seg button').nth(1).click()
  await click('Фасады · Орех')
  const preview = await facadeBrightness()
  await click('Добавить в комнату')
  const placedBrightness = await facadeBrightness()
  assert(preview > placedBrightness + 15, `Preview ${preview}, placed ${placedBrightness}`)
  const item = (await stored()).items.at(-1)
  assert.equal(item.w, 1600)
  assert.equal(item.front, 'walnut')
  assert.deepEqual(await cues(), [170, 110])
  await click('Отменить')
  assert.equal((await stored()).items.length, 2)
  await p.reload()
  await click('Добавить · Комод')
  await shot('silent')
  assert.deepEqual(await cues(), [])
  assert.equal((await stored()).items.length, 3)
  assert.deepEqual(errors, [])
  console.log(
    'PASS preview, compare, price, quick add, undo, sounds, mute persistence, drag in plan and 3D, collision and cancel',
  )
} catch (error) {
  console.log(errors)
  await shot('failed')
  throw error
} finally {
  await browser.close()
  await server?.close()
}
