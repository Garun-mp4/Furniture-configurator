import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
await mkdir('artifacts', { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 4198, strictPort: true } })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const url = 'http://127.0.0.1:4198/configurator/?profile'
const errors = []
async function open(width, height, touch = false) {
  const p = await browser.newPage({
    viewport: { width, height },
    hasTouch: touch,
    isMobile: touch,
    deviceScaleFactor: touch ? 2 : 1,
  })
  p.on('console', (m) => {
    if (
      m.type() === 'error' ||
      /GL_INVALID|WebGL: INVALID|THREE.WebGLRenderer: (?!Context Lost|Context Restored)/.test(m.text())
    ) {
      errors.push(m.text())
      console.log(m.text().slice(-300))
    }
  })
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  p.setDefaultTimeout(5200)
  await p.goto(url)
  await p.getByRole('button', { name: 'Пропустить', exact: true }).click()
  await p.waitForFunction(() => document.querySelector('canvas')?.stats?.().frames > 1)
  return p
}
const shot = async (p, id) => {
  await p.waitForTimeout(360)
  await p.screenshot({ path: 'artifacts/' + id + '.png' })
}
const state = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('mebel:v1:auto')))
const stats = (p) => p.evaluate(() => document.querySelector('canvas').stats())
const btn = (p, name) => p.getByRole('button', { name, exact: true })
const click = (p, name) => btn(p, name).click()
const num = async (p, name, value) => {
  const input = p.getByRole('spinbutton', { name, exact: true })
  await input.fill(String(value))
  await input.press('Enter')
}
const save = async (p) => {
  await p.waitForTimeout(440)
  return state(p)
}
let page
try {
  console.log('Chrome', browser.version())
  page = await open(1600, 900)
  const p = page
  await shot(p, '01-start')
  console.log(
    'GPU',
    await p.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2')
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    }),
  )
  const original = await state(p)
  assert.equal(original.items.length, 4)
  const idle = await stats(p)
  await p.waitForTimeout(850)
  assert.equal((await stats(p)).frames, idle.frames)
  console.log('idle', idle)
  const stage = await p.locator('canvas').first().boundingBox()
  const drag = async (x, y, dx, dy) => {
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.mouse.move(x + dx, y + dy, { steps: 10 })
    await p.mouse.up()
  }
  await click(p, 'Вид сверху')
  await p.waitForTimeout(100)
  const cx = stage.x + stage.width / 2,
    cz = stage.y + stage.height / 2,
    ratio = (stage.height * 4250) / (6000 * 4700)
  await drag(cx - 120 * ratio, cz - 2034 * ratio, 0, 200)
  assert.ok((await save(p)).items[0].z > -1000, 'drag to middle')
  await drag(cx - 120 * ratio, cz - 2034 * ratio + 200, 151, -200)
  assert.ok((await save(p)).items[0].z > -1000, 'overlap cancelled')
  await click(p, 'Отменить')
  assert.equal((await save(p)).items[0].z, -2034)
  await click(p, 'Перспектива')
  await click(p, 'Фокус на предмете')
  await shot(p, '08-wardrobe')
  await num(p, 'Высота', 2280)
  await click(p, 'Отменить')
  assert.equal(await p.getByLabel('Высота', { exact: true }).inputValue(), '2400')
  await click(p, 'Повторить')
  await p.locator('.seg.blue button').nth(3).click()
  await p.locator('.seg.blue button').nth(2).click()
  await click(p, 'Наполнение')
  await click(p, 'Увеличить · Полки')
  await click(p, 'Увеличить · Ящики')
  await shot(p, 'inside')
  await p.mouse.click(cx, cz)
  assert.equal(await btn(p, '№ 2').getAttribute('aria-pressed'), 'true')
  await btn(p, '№ 1').click()
  await p.getByRole('switch', { name: 'Выдвинуть ящики' }).click()
  await p.waitForTimeout(450)
  let a = await save(p)
  assert.equal(a.items[0].sections[0].shelves.length, 4)
  assert.equal(a.items[0].sections[0].drawers, 3)
  await p.locator('.inspector>.seg button').nth(1).click()
  await p.waitForTimeout(150)
  await click(p, 'Дверь 1 · Орех')
  console.log('door change', (await save(p)).items[0].doors)
  await p.getByRole('switch', { name: 'Зеркало на двери' }).click()
  await shot(p, '09-material')
  await p.locator('.inspector>.seg button').first().click()
  await p.getByText('Дополнительные настройки').click()
  const doors = p.getByRole('switch', { name: 'Открыть двери' })
  await doors.click()
  await shot(p, 'doors')
  await doors.click()
  await p.locator('nav').getByRole('button', { name: 'Проект', exact: true }).click()
  await p.getByLabel('Графика').selectOption('Высокое')
  await p.locator('.line').first().click()
  await shot(p, 'mirror')
  await p.locator('nav button').first().click()
  await p.locator('header .save').click()
  await p.getByLabel('Название проекта').fill('Спальня')
  await click(p, 'Сохранить копию')
  await save(p)
  await p.reload()
  await p.waitForFunction(() => document.querySelector('canvas')?.stats?.().frames > 1)
  a = await state(p)
  assert.equal(a.name, 'Спальня')
  assert.equal(a.items[0].doors[0].mat, 'walnut')
  assert.equal(a.items[0].doors[0].mirror, true)
  await click(p, 'Начать с пустой комнаты')
  await click(p, 'Продолжить')
  await shot(p, '02-empty')
  await p.locator('.left .menu').filter({ hasText: 'Размеры' }).click()
  await num(p, 'Длина', 5100)
  await num(p, 'Ширина', 4500)
  await num(p, 'Высота', 2810)
  await shot(p, '03-plan')
  await p.locator('.left .menu').filter({ hasText: 'Окна и двери' }).click()
  await num(p, 'Ширина', 1650)
  await shot(p, '04-opening')
  const openingOffset = (await state(p)).room.openings[0].offset
  const planRatio = (ratio * 4700) / 5100
  await drag(cx - 2550 * planRatio, cz + (2250 - openingOffset - 825) * planRatio, 0, 30)
  assert.ok((await save(p)).room.openings[0].offset < openingOffset, 'opening moved')
  await p.locator('nav button').nth(2).click()
  await click(p, 'Перспектива')
  await click(p, 'Стены · Белый матовый')
  await shot(p, '05-room')
  await p.locator('nav button').first().click()
  await p.locator('.card').first().click()
  await shot(p, '06-preview')
  await click(p, 'Добавить в комнату')
  await shot(p, '07-placement')
  await click(p, 'Настроить шкаф')
  await num(p, 'Ширина', 2200)
  for (const i of [1, 2, 3]) {
    await p.locator('.card').nth(i).click()
    await click(p, 'Добавить в комнату')
  }
  a = await save(p)
  assert.equal(a.items.length, 4)
  assert.equal(a.items[0].w, 2200)
  await click(p, 'Вид сверху')
  await p.locator('nav').getByRole('button', { name: 'Проект', exact: true }).click()
  await shot(p, '10-project')
  for (const name of ['Снимок PNG', 'Экспорт JSON']) {
    const dl = p.waitForEvent('download')
    await click(p, name)
    assert.ok((await dl).suggestedFilename())
  }
  await p.locator('header .primary').click()
  await click(p, 'Закрыть').catch(() => p.keyboard.press('Escape'))
  console.log('desktop workflow passed')
  page = await open(390, 844, true)
  const m = page
  await shot(m, 'mobile')
  await m.touchscreen.tap(188, 405)
  await m.locator('.inspector').waitFor()
  await shot(m, 'mobile-peek')
  await btn(m, 'Настроить').tap()
  await shot(m, 'mobile-edit')
  await num(m, 'Высота', 2150)
  assert.equal((await save(m)).items[0].h, 2150)
  await m.setViewportSize({ width: 844, height: 390 })
  await shot(m, 'landscape')
  await m.close()
  console.log('touch workflow passed')
  page = p
  await p.locator('nav button').first().click()
  const many = {
    ...original,
    room: {
      ...original.room,
      vertices: original.room.vertices.map((v) => ({
        ...v,
        x: Math.sign(v.x) * 6750,
        z: Math.sign(v.z) * 6000,
      })),
      rug: false,
      w: 13500,
      d: 12000,
      openings: [],
    },
    items: Array.from({ length: 30 }, (_, i) => ({
      ...original.items[0],
      id: 'i' + i,
      x: ((i % 6) - 2.5) * 2100,
      z: (Math.floor(i / 6) - 2) * 2050,
    })),
  }
  {
    await p.locator('nav').getByRole('button', { name: 'Проект', exact: true }).click()
    await p.locator('input[type=file]').setInputFiles({
      name: 'stress.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(many)),
    })
    // The async import switches to room dimensions on completion.
    await p.locator('.right').getByText('Размеры комнаты', { exact: true }).waitFor()
    await p.locator('nav button').first().click()
  }
  await p.locator('.line').nth(29).waitFor()
  assert.equal(await p.locator('.line').count(), 30)
  await click(p, 'Ортографический вид')
  await shot(p, 'stress')
  const measure = async (p) =>
    p.evaluate(async () => {
      const canvas = document.querySelector('canvas')
      const start = performance.now(),
        f = canvas.stats().frames
      for (let i = 0; i < 120; i++) {
        canvas.dispatchEvent(
          new WheelEvent('wheel', { deltaY: i % 2 ? 7 : -7, clientX: 700, clientY: 450 }),
        )
        await new Promise(requestAnimationFrame)
      }
      return {
        ...canvas.stats(),
        fps: ((canvas.stats().frames - f) * 1000) / (performance.now() - start),
      }
    })
  console.log('30 items', await measure(p))
  await p.locator('.line').first().click()
  await p.waitForTimeout(400)
  const trial = async (p) =>
    p.evaluate(async () => {
      const slider = document.querySelector('.inspector input[type=range]')
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      const samples = []
      slider.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      for (let i = 0; i < 100; i++) {
        const t = performance.now()
        setter.call(slider, String(1400 + i * 4))
        slider.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise(requestAnimationFrame)
        samples.push(performance.now() - t)
      }
      slider.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
      samples.sort((a, b) => a - b)
      return {
        ...document.querySelector('canvas').stats(),
        p50: samples[50],
        p95: samples[95],
        heap: performance.memory?.usedJSHeapSize,
      }
    })
  const session = await p.context().newCDPSession(p)
  for (let i = 0; i < 3; i++) {
    console.log('resize', i, await trial(p))
    await session.send('HeapProfiler.collectGarbage')
    console.log('live heap', (await session.send('Runtime.getHeapUsage')).usedSize)
  }
  assert.equal((await save(p)).items[0].w, 1796)
  console.log('low graphics test')
  await p.locator('nav').getByRole('button', { name: 'Проект', exact: true }).click()
  await p.getByLabel('Графика').selectOption('Низкое')
  await p.waitForTimeout(350)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  console.log('low, 4x CPU throttle', await measure(p))
  await session.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await p.evaluate(() => {
    const ext = document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context')
    ext.loseContext()
    setTimeout(() => ext.restoreContext(), 300)
  })
  await p.waitForTimeout(100)
  assert.equal(await p.locator('canvas[data-lost]').count(), 1)
  await p.waitForTimeout(800)
  assert.equal(await p.locator('canvas[data-lost]').count(), 0)
  await p.getByLabel('Графика').selectOption('Среднее')
  await p.waitForTimeout(400)
  assert.deepEqual(errors, [])
  console.log('PASS')
} catch (e) {
  if (!page?.isClosed()) await page?.screenshot({ path: 'artifacts/fail.png' })
  throw e
} finally {
  await browser.close()
  await server.close()
}
