import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { sameView, capture } from './camera-check.mjs'
import { chromium } from 'playwright'
import { preview } from 'vite'

mkdirSync('artifacts', { recursive: true })
const url = process.env.MOBILE_URL || 'http://127.0.0.1:4194/configurator/'
const server = process.env.MOBILE_URL
  ? null
  : await preview({ preview: { host: '127.0.0.1', port: 4194, strictPort: true } })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
})
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
page.setDefaultTimeout(7500)
const button = (name) => page.getByRole('button', { name, exact: true })
const tap = (name) => button(name).tap()
const stage = page.locator('.stage')
const screen = async (name) => {
  await page.waitForTimeout(430)
  await page.screenshot({ path: 'artifacts/phone-' + name + '.jpg', quality: 92 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth))
  return Math.round((await stage.boundingBox()).height)
}
const level = async (name) => {
  await page.locator('.app[data-level="' + name + '"] .inspector').waitFor()
  await page.waitForTimeout(500)
}
const device = await page.context().newCDPSession(page)
async function swipe(locator, dx, dy, held) {
  const b = await locator.boundingBox()
  for (let i = 0; i < 7; i++) {
    if (i === 6 && held) await held()
    await device.send('Input.dispatchTouchEvent', {
      type: i === 0 ? 'touchStart' : i === 6 ? 'touchEnd' : 'touchMove',
      touchPoints:
        i === 6 ? [] : [{ x: b.x + b.width / 2 + (dx * i) / 5, y: b.y + b.height / 2 + (dy * i) / 5 }],
    })
  }
}
const grip = page.locator('.phone-grip')
async function checkHeader() {
  const offset = await page.locator('dialog[open] h2, .pane:visible > h2').evaluate((heading) => {
    const range = document.createRange()
    range.selectNodeContents(heading.firstChild)
    const title = range.getBoundingClientRect()
    const control = (
      heading.querySelector('button') || heading.parentElement.querySelector('.fold')
    ).getBoundingClientRect()
    return Math.abs(title.top + title.height / 2 - control.top - control.height / 2)
  })
  assert(offset <= 2, 'Title and control centers differ by ' + offset)
}
async function resizeBy(delta, side = false) {
  const axis = side ? 'width' : 'height'
  const pane = page.locator('.pane:visible')
  const before = (await pane.boundingBox())[axis]
  const scene = (await stage.boundingBox())[axis]
  const check = async () => {
    const actual = (await pane.boundingBox())[axis]
    assert(Math.abs(actual - before - delta) <= 1, 'Panel should follow the pointer, got ' + actual)
    assert(Math.abs((await stage.boundingBox())[axis] - scene + delta) <= 1)
    assert(
      await page
        .locator('canvas')
        .first()
        .evaluate(
          (el) =>
            Math.abs(el.height - el.clientHeight * el.stats().dpr) <= 1 &&
            Math.abs(el.width - el.clientWidth * el.stats().dpr) <= 1,
        ),
    )
  }
  assert.equal(await grip.locator('svg').count(), 0)
  await swipe(grip, side ? -delta : 0, side ? 0 : -delta, async () => {
    await page.waitForTimeout(100)
    await check()
  })
  await page.waitForTimeout(300)
  await check()
}
try {
  await page.goto(url + '?profile')
  await tap('Пропустить')
  await page.waitForFunction(() => document.querySelector('canvas').stats().frames > 1)
  assert.deepEqual(await page.locator('nav button').allTextContents(), [
    'Мебель',
    'Комната',
    'Свет',
    'Проект',
  ])
  const home = await screen('home')
  await page.touchscreen.tap(188, 400)
  const peek = await screen('selected')
  assert(peek > 660)
  assert.equal(await page.locator('nav:visible').count(), 0)
  await swipe(grip, 0, 48)
  await level('peek')
  await resizeBy(184)
  await level('work')
  const work = await screen('sizes')
  assert(work >= 500)
  assert(
    await page.locator('.inspector').evaluate((pane) => {
      const scroller = pane.querySelector('.scroll').getBoundingClientRect()
      return [...pane.querySelectorAll('input[type=number]')]
        .slice(0, 3)
        .every((input) => input.getBoundingClientRect().bottom <= scroller.bottom)
    }),
  )
  const width = page.getByRole('spinbutton', { name: 'Ширина', exact: true })
  // Simulate a visual viewport change without touching the layout viewport.
  // Desktop headless Chrome doesn't display an OS software keyboard.
  await width.focus()
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, value: 433 })
    visualViewport.dispatchEvent(new Event('resize'))
  })
  await screen('keyboard')
  assert((await width.boundingBox()).y + 40 < 433)
  assert.equal(await page.locator('header:visible').count(), 0)
  await width.fill('1760')
  await width.press('Enter')
  await page.evaluate(() => {
    Reflect.deleteProperty(visualViewport, 'height')
    visualViewport.dispatchEvent(new Event('resize'))
  })
  await page.locator('header:visible').waitFor()
  await tap('Отделка')
  await tap('Фасады · Орех')
  await screen('finish')
  await tap('Развернуть панель')
  await level('large')
  await tap('Наполнение')
  const large = await screen('inside')
  assert(large > 215 && large < work)
  await tap('Увеличить · Полки')
  await resizeBy(-145)
  await level('work')
  await swipe(grip, 0, 318)
  await level('peek')
  await swipe(grip, 0, 45)
  await level('peek')
  await tap('Настроить')
  assert.equal(await button('Наполнение').getAttribute('aria-pressed'), 'true')
  await level('work')
  await tap('Свернуть настройки')
  await level('peek')
  console.log('390×844, высота сцены', { home, peek, work, large })
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('mebel:v1:auto')).items[0])
  assert.equal(saved.w, 1760)
  assert.equal(saved.front, 'walnut')
  assert.equal(saved.sections[0].shelves.length, 4)
  await tap('Ещё')
  await tap('Точное положение')
  await level('work')
  await page.getByRole('spinbutton', { name: 'Поворот', exact: true }).waitFor()
  await tap('К настройкам')
  await level('work')
  const auto = await stage.screenshot()
  await swipe(stage, 52, 5)
  await page.waitForTimeout(500)
  const manual = await stage.screenshot()
  const manualPose = await capture(page)
  assert(!manual.equals(auto), 'One-finger rotation should change the view')
  await tap('Настройки вида')
  await tap('Сетка 250 мм')
  await tap('Настройки вида')
  await tap('Сетка 250 мм')
  await page.waitForTimeout(300)
  assert.deepEqual(await capture(page), manualPose)
  assert.equal(await button('Настройки вида').getAttribute('aria-expanded'), 'false')
  await sameView(manual, await stage.screenshot(), true)
  await tap('Готово')
  await tap('Мебель')
  await screen('catalog')
  await checkHeader()
  assert(
    await page.locator('.cards').evaluate((el) => {
      const first = el.children[0].getBoundingClientRect(),
        second = el.children[1].getBoundingClientRect()
      return (
        first.y === second.y &&
        first.right < second.left &&
        el.children[5].getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom
      )
    }),
  )
  await tap('Добавить · Комод')
  await level('peek')
  await tap('Отменить добавление')
  await tap('Мебель')
  const search = page.getByPlaceholder('Поиск мебели')
  await search.fill('стол')
  await page.locator('.card').first().tap()
  await page.locator('.inspector.preview').waitFor()
  assert.equal(await page.locator('.cards:visible').count(), 0)
  await resizeBy(60)
  await screen('try')
  await tap('Назад')
  assert.equal(await search.inputValue(), 'стол')
  await page.locator('.card').first().tap()
  await tap('Добавить в комнату')
  await level('peek')
  for (const [width, height] of [
    [844, 390],
    [568, 320],
    [768, 1024],
    [375, 667],
    [360, 740],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    const brief = await screen(width + '-selected')
    await tap('Настроить')
    await level('work')
    const edit = await screen(width + '-edit')
    assert(await page.locator('.inspector').evaluate((el) => el.clientWidth >= el.scrollWidth - 1))
    if (width === 844) await resizeBy(54, true)
    console.log(width, height, { brief, edit })
    await tap('Свернуть настройки')
    await level('peek')
  }
  await tap('Ещё')
  await tap('Удалить предмет')
  await tap('Проект')
  await screen('project')
  await checkHeader()
  await page.locator('.menu').filter({ hasText: 'Мебель в комнате · 4' }).tap()
  await checkHeader()
  await page.locator('.line').first().tap()
  await level('peek')
  await tap('Снять выделение')
  await tap('Сохранить проект')
  const dialog = page.getByRole('dialog', { name: 'Сохранить проект' })
  await dialog.locator('.tour-screen').waitFor()
  const close = await dialog.getByTitle('Закрыть').boundingBox()
  const screenBox = await dialog.locator('.tour-screen').boundingBox()
  assert(close.width >= 44 && close.height >= 44)
  assert(close.y >= screenBox.y && close.y + close.height <= screenBox.y + screenBox.height)
  assert(Math.abs(screenBox.x + screenBox.width - close.x - close.width) <= 8)
  await tap('Закрыть')
  await tap('Комната')
  await screen('room-menu')
  await checkHeader()
  await tap('Форма комнаты')
  await screen('room-shape')
  await checkHeader()
  await resizeBy(64)
  await resizeBy(-45)
  await swipe(grip, 0, -180)
  assert((await stage.boundingBox()).height >= 160)
  await swipe(grip, 0, 206)
  const min = await screen('room-min')
  const compact = await page.locator('.right[data-room]').boundingBox()
  assert(compact.height <= 180)
  const done = await button('Готово').boundingBox()
  const title = await page.locator('.right h2').boundingBox()
  assert(Math.abs(done.y - title.y) < 1)
  await swipe(page.locator('.right .scroll'), 0, -36)
  assert((await page.locator('.right .scroll').evaluate((el) => el.scrollTop)) > 0)
  await swipe(grip, 0, 94)
  assert.equal(await screen('room-stop'), min)
  await page.getByRole('heading', { name: 'Форма комнаты' }).waitFor()
  await resizeBy(95)
  await tap('Назад')
  for (const section of ['Размеры', 'Стены и углы', 'Окна и двери', 'Препятствия']) {
    await tap(section)
    await checkHeader()
    await swipe(grip, 0, 125)
    await checkHeader()
    const heading = await page.locator('.right h2').boundingBox()
    const action = await page.locator('.right > .primary').boundingBox()
    assert.equal(heading.y, action.y)
    assert.equal(heading.height, action.height)
    await tap('Назад')
  }
  await tap('Отделка')
  await checkHeader()
  await tap('Стены · Белый матовый')
  await tap('Готово')
  await tap('Настройки вида')
  await tap('Сетка 250 мм')
  await tap('Настройки вида')
  assert.equal(await button('Сетка 250 мм').getAttribute('aria-pressed'), 'true')
  await tap('Полный экран')
  await tap('Выйти из полноэкранного режима')
  await page.locator('nav').waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS mobile sheets, catalog, room, project, fullscreen, no console errors')
} catch (e) {
  await screen('error')
  throw e
} finally {
  await browser.close()
  await server?.close()
}
