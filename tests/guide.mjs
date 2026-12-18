import { sameView, capture } from './camera-check.mjs'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'

mkdirSync('artifacts', { recursive: true })
const url = 'http://127.0.0.1:4195/configurator/'
const server = await preview({ preview: { host: '127.0.0.1', port: 4195, strictPort: true } })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const errors = []
async function open(width, height, touch = false, query = '') {
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: touch,
    hasTouch: touch,
    reducedMotion: touch ? 'reduce' : 'no-preference',
  })
  page.setDefaultTimeout(9500)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(url + (query ? query + '&' : '?') + 'profile')
  await page.locator('dialog.guide[open]').waitFor()
  return page
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
const saved = (p) => p.evaluate(() => localStorage.getItem('mebel:v1:auto'))
const guide = (p) => p.getByRole('dialog', { name: 'Обучение' })
async function check(p, n) {
  await p.getByText('Шаг ' + n + ' из 5', { exact: true }).waitFor()
  await p.evaluate(() => document.fonts.ready)
  await p.waitForTimeout(100)
  const state = await p.evaluate(() => {
    const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect()
    const card = rect('.guide-card'),
      highlight = rect('.guide-focus'),
      panel = rect('.guide-panel')
    const visible = (r) =>
      r.left >= 0 &&
      r.top >= 0 &&
      r.right <= innerWidth + 1 &&
      r.bottom <= innerHeight + 1 &&
      r.width > 0 &&
      r.height > 0
    const overlaps = (r) =>
      r.width > 0 &&
      Math.min(card.right, r.right) > Math.max(card.left, r.left) &&
      Math.min(card.bottom, r.bottom) > Math.max(card.top, r.top)
    return {
      card: visible(card),
      focus: visible(highlight),
      unobstructed: !overlaps(highlight) && (!panel || !overlaps(panel)),
      next: visible(rect('.guide-actions .primary')),
      inside: document.querySelector('dialog.guide').contains(document.activeElement),
    }
  })
  assert(Object.values(state).every(Boolean), JSON.stringify({ size: p.viewportSize(), step: n, state }))
}
async function shot(p, title) {
  await p.waitForTimeout(250)
  await p.screenshot({ path: 'artifacts/guide-' + title + '.jpg', quality: 92 })
}
async function returning(p) {
  await p.reload()
  await p.locator('canvas').first().waitFor()
  await p.waitForTimeout(400)
  assert.equal(await guide(p).count(), 0)
  if (p.viewportSize().width > 1000) assert(await button(p, 'Обучение').isVisible())
}

try {
  const p = await open(1440, 900)
  await check(p, 1)
  await shot(p, 'intro')
  const initial = await saved(p)
  assert(initial)
  const before = await p.screenshot({ clip: { x: 540, y: 500, width: 360, height: 160 } })
  await p.mouse.move(650, 580)
  await p.mouse.down()
  await p.mouse.move(710, 580, { steps: 6 })
  await p.mouse.up()
  await p.waitForTimeout(150)
  assert(
    !before.equals(await p.screenshot({ clip: { x: 540, y: 500, width: 360, height: 160 } })),
    'The room did not rotate',
  )
  await button(p, 'Показать план').click()
  await p.locator('.views button[aria-pressed=true]').filter({ hasText: 'План' }).waitFor()
  await button(p, 'Показать 3D').click()
  await p.keyboard.press('ArrowRight')
  await check(p, 2)
  await shot(p, 'room')
  await p.keyboard.press('ArrowLeft')
  await check(p, 1)
  await button(p, 'Далее').click()
  await button(p, 'Далее').click()
  await check(p, 3)
  await button(p, 'Назад').click()
  await check(p, 2)
  for (let step = 3; step <= 5; step++) {
    await button(p, 'Далее').click()
    await check(p, step)
  }
  await button(p, 'Готово').click()
  assert.equal(await guide(p).count(), 0)
  assert.equal(await p.locator('.views button[aria-pressed=true]').textContent(), '3D')
  assert.equal(await saved(p), initial)
  await returning(p)
  await p.waitForTimeout(350)
  const camera = await capture(p)
  const unchanged = await saved(p)
  const roomView = await p.locator('.stage').screenshot()
  await button(p, 'Обучение').click()
  await button(p, 'Показать план').click()
  await p.keyboard.press('Escape')
  await p.waitForTimeout(250)
  assert.deepEqual(await capture(p), camera)
  assert.equal(await saved(p), unchanged)
  await sameView(roomView, await p.locator('.stage').screenshot())
  // The guide should leave a partially configured item and the search untouched.
  await p.getByPlaceholder('Поиск мебели').fill('шкаф')
  await p.locator('.card').first().click()
  const width = p.locator('.preview input[type=number]').first()
  await width.fill('2150')
  await width.press('Enter')
  await button(p, 'Обучение').click()
  await check(p, 1)
  await button(p, 'Далее').click()
  await button(p, 'Далее').click()
  await p.keyboard.press('Escape')
  assert.equal(await guide(p).count(), 0)
  assert.equal(await p.getByPlaceholder('Поиск мебели').inputValue(), 'шкаф')
  assert.equal(await width.inputValue(), '2150')
  assert.equal(await saved(p), initial)
  assert(await button(p, 'Обучение').evaluate((e) => e === document.activeElement))
  await p.locator('nav').getByText('Проект', { exact: true }).click()
  await button(p, 'Управление и клавиши').click()
  await button(p, 'Пройти обучение').click()
  await check(p, 1)
  await button(p, 'Пропустить').click()
  assert.equal(await p.locator('dialog[open]').count(), 0)
  await p.close()
  console.log('PASS first visit, keyboard, back, finish, repeat and draft preservation')

  const phone = await open(390, 844, true, '?model=swing')
  await check(phone, 1)
  await button(phone, 'Пропустить').tap()
  await button(phone, 'Добавить в комнату').waitFor()
  await returning(phone)
  await button(phone, 'Закрыть панель').tap()
  await button(phone, 'Проект').tap()
  await button(phone, 'Обучение').tap()
  for (let n = 1; n <= 5; n++) {
    for (const [width, height] of [
      [320, 568],
      [568, 320],
      [844, 390],
      [390, 844],
    ]) {
      await phone.setViewportSize({ width, height })
      await check(phone, n)
    }
    if (n === 3) await shot(phone, 'mobile')
    await button(phone, n === 5 ? 'Готово' : 'Далее').tap()
  }
  await button(phone, 'Обучение').waitFor()
  await phone.close()
  console.log('PASS skip, mobile catalog deep link, all five steps in portrait and landscape')
  const room = await open(1280, 800, false, '?room=living&finish=walnut')
  await button(room, 'Далее').click()
  await room.keyboard.press('Escape')
  assert.equal(await saved(room), null)
  assert.equal(await room.evaluate(() => history.state?.formaDraft), undefined)
  await returning(room)
  await room.close()
  assert.deepEqual(errors, [])
  console.log('PASS room link without autosave or draft, no console errors')
} finally {
  await browser.close()
  await server.close()
}
