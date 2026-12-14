import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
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
async function swipe(locator, dx, dy) {
  const b = await locator.boundingBox()
  for (let i = 0; i < 7; i++) {
    await device.send('Input.dispatchTouchEvent', {
      type: i === 0 ? 'touchStart' : i === 6 ? 'touchEnd' : 'touchMove',
      touchPoints:
        i === 6 ? [] : [{ x: b.x + b.width / 2 + (dx * i) / 5, y: b.y + b.height / 2 + (dy * i) / 5 }],
    })
  }
}
try {
  await page.goto(url + '?profile')
  await tap('Пропустить')
  await page.waitForFunction(() => document.querySelector('canvas').stats().frames > 1)
  assert.deepEqual(await page.locator('nav button').allTextContents(), ['Мебель', 'Комната', 'Проект'])
  const home = await screen('home')
  await page.touchscreen.tap(188, 400)
  const peek = await screen('selected')
  assert(peek > 660)
  assert.equal(await page.locator('nav:visible').count(), 0)
  await swipe(page.locator('.phone-grip'), 0, -78)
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
  await swipe(page.locator('.phone-grip'), 0, 90)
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
  assert(!manual.equals(auto), 'One-finger rotation should change the view')
  await tap('Настройки вида')
  await tap('Сетка 250 мм')
  await tap('Настройки вида')
  await tap('Сетка 250 мм')
  await page.waitForTimeout(300)
  assert(manual.equals(await stage.screenshot()), 'Rendering should preserve a manual camera pose')
  await tap('Готово')
  await tap('Мебель')
  await screen('catalog')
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
  const search = page.getByPlaceholder('Поиск мебели')
  await search.fill('стол')
  await page.locator('.card').first().tap()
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
    console.log(width, height, { brief, edit })
    await tap('Свернуть настройки')
    await level('peek')
  }
  await tap('Ещё')
  await tap('Удалить предмет')
  await tap('Проект')
  await page.locator('.menu').filter({ hasText: 'Мебель в комнате · 4' }).tap()
  await page.locator('.line').first().tap()
  await level('peek')
  await tap('Снять выделение')
  await tap('Комната')
  await tap('Отделка')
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
