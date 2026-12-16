import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
mkdirSync('artifacts', { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 4197, strictPort: true } })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const url = 'http://127.0.0.1:4197/configurator/?profile'
const errors = []
let p
async function start(mobile = false) {
  p = await browser.newPage(
    mobile
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
      : { viewport: { width: 1440, height: 900 } },
  )
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => errors.push(e.stack))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await p.goto(url)
  await p.getByRole('button', { name: 'Пропустить', exact: true }).click()
  await p.waitForFunction(() => document.querySelector('canvas')?.stats?.().frames > 1)
}
const button = (name) => p.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const menu = (name) => p.locator('.left .menu').filter({ hasText: name }).click()
const field = async (name, value) => {
  const el = p.getByRole('spinbutton', { name, exact: true })
  await el.fill(String(value))
  await el.press('Enter')
}
const read = async () => {
  await p.waitForTimeout(460)
  return p.evaluate(() => JSON.parse(localStorage.getItem('mebel:v1:auto')))
}
const screenshot = async (name) => {
  await p.waitForTimeout(300)
  await p.screenshot({ path: 'artifacts/' + name + '.png' })
}
const nav = (i) => p.locator('nav button').nth(i).click()
const empty = async () => {
  await nav(3)
  await p.locator('main').getByRole('button', { name: 'Новый проект', exact: true }).click()
  await click('Продолжить')
}
async function map(r) {
  await p.waitForTimeout(200)
  const b = await p.locator('canvas').first().boundingBox()
  const scale = (4250 * Math.min(b.width, b.height)) / 6000 / Math.max(r.w, r.d)
  const left = Math.min(...r.vertices.map((v) => v.x)),
    top = Math.min(...r.vertices.map((v) => v.z))
  return (x, z) => [
    b.x + b.width / 2 + (x - left - r.w / 2) * scale,
    b.y + b.height / 2 + (z - top - r.d / 2) * scale,
  ]
}
try {
  await start()
  await nav(1)
  await menu('Окна и двери')
  await p.getByText('Дверь 2', { exact: true }).click()
  assert.equal(await button('Внутрь').getAttribute('aria-pressed'), 'true')
  await click('Наружу')
  await screenshot('door-plan-out')
  await click('Показать открытой в 3D')
  await screenshot('door-3d-out')
  await click('Внутрь')
  await screenshot('door-3d-in')
  await click('Вернуться на план')
  await click('Отменить')
  assert.equal((await read()).room.openings[1].swing, 'out')
  await click('Повторить')
  assert.equal((await read()).room.openings[1].swing, 'in')
  await menu('Форма комнаты')
  await screenshot('presets')
  await click('Г-образная')
  const shape = await read()
  assert.equal(shape.room.vertices.length, 6)
  assert.equal(shape.items.length, 4)
  assert.equal(shape.room.openings.length, 2)
  await screenshot('polygon-plan')
  await click('На 90°')
  assert.equal((await read()).room.d, shape.room.w)
  await click('Отразить')
  await click('Готово')
  await screenshot('polygon-3d')
  await p.reload()
  await nav(1)
  await menu('Стены и углы')
  assert.equal(await p.locator('.edge-row').count(), 6)
  console.log('PASS demo reshaping and reload')
  await p.locator('.edge-row').first().click()
  const length = await p.getByRole('spinbutton', { name: 'Длина стены' }).inputValue()
  const profile = await p
    .getByRole('slider', { name: 'Длина стены · ползунок' })
    .evaluate(async (input, value) => {
      const canvas = document.querySelector('canvas'),
        start = canvas.stats()
      const t = [],
        setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      for (let i = 0; i < 80; i++) {
        const now = performance.now()
        setter.call(input, String(+value + (i % 2 === 0 ? 10 : 0)))
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise(requestAnimationFrame)
        t.push(performance.now() - now)
      }
      t.sort((a, b) => a - b)
      return { start, end: canvas.stats(), p50: t[40], p95: t[76] }
    }, length)
  console.log('80 wall edits', profile)
  assert.ok(profile.end.frames - profile.start.frames >= 75)
  await empty()
  await menu('Стены и углы')
  const r = (await read()).room,
    point = await map(r)
  const mid = point(0, -r.d / 2)
  await p.mouse.click(mid[0], mid[1] - 26)
  await p.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Длина стены')
  await field('Длина стены', 4200)
  assert.equal((await read()).room.w, 4200)
  await click('Отменить')
  await p.waitForTimeout(220)
  await p.mouse.move(...mid)
  await p.mouse.down()
  await p.mouse.move(mid[0], mid[1] + 50, { steps: 10 })
  await p.mouse.up()
  assert.ok((await read()).room.d < r.d)
  await click('Отменить')
  assert.equal((await read()).room.d, r.d)
  await p.mouse.click(...point(-r.w / 2, -r.d / 2))
  await click('Сделать скос')
  assert.equal((await read()).room.vertices.length, 5)
  await click('Отменить')
  await p.locator('.edge-row').first().click()
  await click('Добавить нишу')
  await field('Ширина', 2000)
  await field('Глубина', 670)
  assert.equal((await read()).room.vertices.length, 8)
  await screenshot('niche')
  await click('Готово')
  await p.locator('.card').first().click()
  await click('Добавить в комнату')
  await field('Зазор с каждой стороны', 20)
  await click('Подогнать размер')
  assert.equal((await read()).items[0].w, 1960)
  await screenshot('niche-3d')
  console.log('PASS canvas edits, undo, niche and custom fit')
  await empty()
  await menu('Форма комнаты')
  await click('Нарисовать свою форму')
  await click('Начать от центра')
  for (const v of [4000, 3000, 2000]) await field('Новая стена', v)
  const input = p.getByLabel('Новая стена')
  await input.fill('4000')
  assert.match(await p.locator('.sketch-issue').innerText(), /Стена 4 пересекает стену 1/)
  assert.ok(await button('Замкнуть').isDisabled())
  await input.press('Enter')
  assert.equal(await p.locator('.sketch-panel strong').innerText(), 'Стена 4')
  await screenshot('sketch-exact-crossing')
  await input.fill('2000')
  assert.equal(await p.locator('.sketch-issue').count(), 0)
  await click('Убрать точку')
  assert.equal(await p.getByLabel('Направление', { exact: true }).inputValue(), '180')
  for (const v of [4000, 2980]) await field('Новая стена', v)
  await click('Замкнуть')
  await screenshot('fix-gap')
  assert.ok(
    await button('Исправить и замкнуть').evaluate(
      (el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
    ),
  )
  await click('Исправить и замкнуть')
  const drawn = (await read()).room
  assert.ok(Math.abs(drawn.w - 4000) < 0.01 && Math.abs(drawn.d - 3000) < 0.01)
  assert.equal(drawn.vertices.length, 4)
  await menu('Форма комнаты')
  await click('Нарисовать свою форму')
  const pt = await map(drawn)
  for (const [x, z] of [
    [-1200, -900],
    [1200, -900],
    [-1200, 900],
    [1200, 900],
  ])
    await p.mouse.click(...pt(x, z))
  assert.match(await p.locator('.sketch-issue').innerText(), /Стена 4 пересекает стену 2/)
  assert.ok(await button('Замкнуть').isDisabled())
  assert.match(await p.locator('.brand small').innerText(), /Контур не сохранён/)
  await p.mouse.click(...pt(-1200, -900))
  assert.equal(await p.locator('.sketch-panel strong').innerText(), 'Стена 4')
  await screenshot('sketch-closure')
  await click('Убрать точку')
  assert.ok(await button('Замкнуть').isEnabled())
  await click('Отмена')
  await click('Нарисовать свою форму')
  for (const [x, z] of [
    [-1400, -800],
    [1400, -800],
    [1400, 1000],
    [0, 1000],
  ])
    await p.mouse.click(...pt(x, z))
  await p.mouse.move(...pt(0, -1300))
  assert.match(await p.locator('.sketch-issue').innerText(), /Стена 4 пересекает стену 1/)
  await screenshot('sketch-hover-crossing')
  await p.mouse.click(...pt(0, -1300))
  assert.equal(await p.locator('.sketch-panel strong').innerText(), 'Стена 4')
  await p.mouse.move(...pt(0, 0))
  assert.equal(await p.locator('.sketch-issue').count(), 0)
  await click('Отмена')
  await click('Нарисовать свою форму')
  for (const [x, z] of [
    [-1700, -1300],
    [900, -1300],
    [1700, -500],
    [1700, 1300],
    [-1700, 1300],
    [-1700, -1300],
  ]) {
    await p.mouse.click(...pt(x, z))
  }
  assert.equal((await read()).room.vertices.length, 5)
  await click('Отменить')
  assert.equal((await read()).room.vertices.length, 4)
  await menu('Препятствия')
  await click('Круглая колонна')
  await field('Диаметр', 440)
  const origin = pt(0, 0)
  await p.mouse.move(...origin)
  await p.mouse.down()
  await p.mouse.move(origin[0] + 50, origin[1] + 40, { steps: 10 })
  await p.mouse.up()
  assert.ok((await read()).room.obstacles[0].x > 100)
  await click('К ближайшей стене')
  assert.equal((await read()).room.obstacles[0].d, 440)
  await menu('Стены и углы')
  await p.locator('.edge-row').first().click()
  await click('Дверь')
  assert.equal((await read()).room.openings.length, 1)
  await p.getByLabel('Петли', { exact: true }).selectOption('left')
  assert.equal((await read()).room.openings[0].hinge, 'left')
  await screenshot('obstacle')
  await click('Наружу')
  assert.equal((await read()).room.openings[0].swing, 'out')
  await screenshot('door-left-out')
  await click('Показать открытой в 3D')
  await screenshot('door-left-3d')
  await p.reload()
  await nav(1)
  await menu('Окна и двери')
  assert.equal(await button('Наружу').getAttribute('aria-pressed'), 'true')
  assert.equal(await p.getByLabel('Петли', { exact: true }).inputValue(), 'left')
  await menu('Препятствия')
  await p.getByText('Круглая колонна 1', { exact: true }).click()
  assert.equal(await p.getByRole('spinbutton', { name: 'Диаметр' }).inputValue(), '440')
  console.log('PASS draft, closure, obstacle, door')
  await start(true)
  await nav(1)
  await menu('Окна и двери')
  await p.getByText('Дверь 2', { exact: true }).tap()
  await button('Наружу').tap()
  await screenshot('mobile-door')
  await button('Показать открытой в 3D').tap()
  await screenshot('mobile-door-3d')
  await click('Вернуться на план')
  await click('Внутрь')
  await click('Назад')
  await menu('Форма комнаты')
  await screenshot('mobile-presets')
  await button('Нарисовать свою форму').tap()
  await p.waitForTimeout(350)
  const canvas = await p.locator('canvas').first().boundingBox()
  const tap = (x, z) => p.touchscreen.tap(canvas.x + canvas.width * x, canvas.y + canvas.height * z)
  await tap(0.22, 0.3)
  await tap(0.78, 0.3)
  await tap(0.78, 0.7)
  await tap(0.5, 0.7)
  await tap(0.5, 0.16)
  assert.match(await p.locator('.sketch-issue').innerText(), /Стена 4 пересекает стену 1/)
  await screenshot('mobile-sketch-crossing')
  await tap(0.22, 0.7)
  assert.equal(await p.locator('.sketch-issue').count(), 0)
  assert.equal(await p.locator('.sketch-panel strong').innerText(), 'Стена 5')
  await button('Отмена').tap()
  await click('С эркером')
  const m = (await read()).room
  assert.equal(m.vertices.length, 8)
  await screenshot('mobile-plan')
  const mobilePoint = await map(m)
  const [x, y] = mobilePoint(m.vertices[2].x, m.vertices[2].z)
  await p.touchscreen.tap(x, y)
  await p.getByRole('spinbutton', { name: 'Внутренний угол' }).waitFor()
  await p.locator('[title="Сдвинуть вправо"]').tap()
  assert.equal((await read()).room.vertices[2].x, m.vertices[2].x + 10)
  await p.setViewportSize({ width: 844, height: 390 })
  await screenshot('mobile-landscape')
  await click('Готово')
  await screenshot('mobile-3d')
  assert.deepEqual(errors, [])
  console.log('PASS portrait and landscape, touch edit, no console errors')
} catch (error) {
  console.log(errors)
  await screenshot('layout-failure')
  throw error
} finally {
  await browser.close()
  await server.close()
}
