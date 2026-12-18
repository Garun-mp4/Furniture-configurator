import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
const server = await preview({ preview: { host: '127.0.0.1', port: 4199, strictPort: true } })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const url = 'http://127.0.0.1:4199/configurator/?profile'
try {
  const errors = []
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const click = async (name) => p.getByRole('button', { name, exact: true }).click()
  const field = async (name, value) => {
    const el = p.getByRole('spinbutton', { name, exact: true })
    await el.fill(String(value))
    await el.press('Enter')
  }
  const read = async () => {
    await p.waitForTimeout(420)
    return p.evaluate(() => JSON.parse(localStorage.getItem('mebel:v1:auto')))
  }
  await p.goto(url)
  await p.getByRole('button', { name: 'Пропустить', exact: true }).click()
  await p.locator('.line').first().click()
  await click('Редактировать отдельно')
  await click('В комнату')
  await click('Дублировать')
  assert.equal((await read()).items.length, 5)
  await click('Удалить предмет')
  assert.equal((await read()).items.length, 4)
  await p.locator('header .save').click()
  await p.getByLabel('Название проекта').fill('Версия 1')
  await click('Сохранить копию')
  await p.locator('nav button').nth(1).click()
  await field('Длина', 4020)
  let data = await read()
  assert.equal(data.room.w, 4020)
  assert.equal(data.items.length, 4)
  await field('Высота', 2100)
  assert.equal((await read()).room.h, 2750)
  await p.locator('nav').getByRole('button', { name: 'Проект', exact: true }).click()
  await click('Мои проекты')
  await p.locator('dialog .row button').first().click()
  data = await read()
  assert.equal(data.room.w, 4100)
  await p.locator('nav').getByRole('button', { name: 'Проект', exact: true }).click()
  await click('Новый проект')
  await click('Продолжить')
  await p.locator('.left .menu').filter({ hasText: 'Окна и двери' }).click()
  await click('Окно')
  await click('Дверь')
  assert.equal((await read()).room.openings.length, 2)
  await p.locator('nav button').first().click()
  await p.locator('.search input').fill('купе')
  await p.locator('.card').first().click()
  await click('Добавить в комнату')
  await click('Настроить шкаф')
  await p.getByText('Дополнительные настройки').click()
  await p.getByRole('switch', { name: 'Открыть двери' }).click()
  await p.waitForTimeout(450)
  assert.equal((await read()).items[0].mode, 'slide')
  await p.locator('.inspector>.seg button').nth(1).click()
  await click('Без дверей')
  assert.equal((await read()).items[0].mode, 'none')
  await click('Распашные')
  assert.equal((await read()).items[0].mode, 'swing')
  await p.locator('header .primary').click()
  const download = p.waitForEvent('download')
  await click('Скачать сводку')
  assert.ok((await download).suggestedFilename().endsWith('.txt'))
  await p.evaluate(() => localStorage.setItem('mebel:v1:auto', '{broken'))
  await p.reload()
  await p.locator('.line').first().click()
  await click('Дублировать')
  await p.waitForFunction(() => history.state?.formaDraft)
  await p.reload()
  await p.locator('.line').nth(4).waitFor()
  assert.equal(await p.evaluate(() => localStorage.getItem('mebel:v1:auto')), '{broken')
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  await mobile.goto(url)
  await mobile.getByRole('button', { name: 'Пропустить', exact: true }).click()
  await mobile.waitForFunction(() => document.querySelector('canvas')?.stats?.().frames > 1)
  const session = await mobile.context().newCDPSession(mobile)
  const frames = () => mobile.evaluate(() => document.querySelector('canvas').stats().frames)
  const before = await frames()
  const pinch = async (type, d) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: d
        ? [
            { x: 195 - d, y: 405, id: 1 },
            { x: 195 + d, y: 405, id: 2 },
          ]
        : [],
    })
  await pinch('touchStart', 40)
  for (let i = 0; i < 8; i++) await pinch('touchMove', 44 + i * 4)
  await pinch('touchEnd', 0)
  await mobile.waitForTimeout(160)
  assert.ok((await frames()) > before)
  const fallback = await browser.newPage()
  await fallback.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (type === 'webgl2') return null
      return original.call(this, type, ...args)
    }
  })
  await fallback.goto(url)
  await fallback.locator('.failure').waitFor({ timeout: 3000 })
  assert.deepEqual(errors, [])
  console.log(
    'PASS snapshots, room resize, duplicate, openings, sliding doors, estimate, pinch, WebGL fallback',
  )
} finally {
  await browser.close()
  await server.close()
}
