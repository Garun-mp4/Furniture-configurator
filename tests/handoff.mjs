import { chromium } from 'playwright'
import { preview } from 'vite'
import { unzipSync, strFromU8 } from 'fflate'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'

mkdirSync('artifacts', { recursive: true })
const origin = 'http://127.0.0.1:4196'
const server = await preview({ preview: { host: '127.0.0.1', port: 4196, strictPort: true } })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const errors = []
const destinations = []
async function session(mobile = false) {
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    ...(mobile
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
      : { viewport: { width: 1440, height: 940 } }),
  })
  context.on('page', (page) => {
    page.setDefaultTimeout(15000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
  })
  // No requests to actual messengers. Exercise normal new-tab navigation using a local response.
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === origin || url.protocol === 'blob:') return route.continue()
    if (route.request().resourceType() !== 'document') return route.fulfill({ status: 204 })
    destinations.push(url)
    return route.fulfill({ contentType: 'text/html', body: '<p>Проверка ссылки</p>' })
  })
  return context.newPage()
}
const by = (page, name) => page.getByRole('button', { name, exact: true })
async function ready(page) {
  await page.waitForFunction(
    () => document.querySelector('canvas')?.width > 50 && !document.querySelector('canvas[data-lost]'),
  )
  await page.waitForTimeout(650)
}
async function saved(page) {
  await page.waitForTimeout(500)
  return page.evaluate(() => JSON.parse(localStorage.getItem('mebel:v1:auto')))
}
async function popup(p, link) {
  const [next] = await Promise.all([p.waitForEvent('popup'), link.click()])
  await next.waitForLoadState()
  return next
}
const shot = (p, name) => p.screenshot({ path: 'artifacts/' + name + '.jpg', quality: 92 })
try {
  const web = await session()
  await web.goto(origin)
  await web.locator('h1').waitFor()
  await web.evaluate(() => document.fonts.ready)
  assert.equal(
    await web.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .some(({ name }) => /\/(three-|schema-|archive-)/.test(name)),
    ),
    false,
  )
  await web.locator('.hero .current').evaluate((el) => el.decode())
  assert.equal(
    await web.locator('video').getAttribute('src'),
    null,
    'Reduced motion must skip video download',
  )
  await shot(web, 'landing')
  await by(web, 'Связаться').click()
  const messages = web.locator('dialog .chats a')
  assert.equal(await messages.count(), 2)
  assert((await messages.first().getAttribute('href')).startsWith('https://t.me/garun_web?text='))
  assert((await messages.last().getAttribute('href')).startsWith('https://wa.me/79964206569?text='))
  await web.keyboard.press('Escape')
  await web.locator('#ideas .arrows button').nth(1).click()
  await web.locator('img.current[src$="sleep.webp"]').waitFor()
  await web.locator('button.pin').first().click()
  const model = await popup(web, web.locator('dialog .models a').first())
  assert.equal(model.url(), origin + '/configurator/?model=swing')
  await by(model, 'Пропустить').click()
  await by(model, 'Добавить в комнату').waitFor()
  assert.equal((await saved(model)).items.length, 4)

  await by(web, 'Закрыть').click()
  const original = await saved(web)
  await by(web.locator('.hero'), 'Графит').click()
  assert.equal(await web.locator('.hero .current').getAttribute('src'), '/interiors/forma-graphite.webp')
  const sample = await popup(web, web.locator('.hero .primary'))
  assert.equal(sample.url(), origin + '/configurator/?room=living&finish=graphite')
  await ready(sample)
  await sample.locator('header').getByText('Гостиная · Графит').waitFor()
  assert.equal(await sample.locator('.line').count(), 5)
  await shot(sample, 'from-landing')
  await sample.locator('.line').first().click()
  await by(sample, 'Удалить предмет').click()
  await sample.waitForFunction(() => window.history.state?.formaDraft)
  const draft = async () =>
    sample.evaluate(() => JSON.parse(localStorage.getItem('mebel:v1:' + history.state.formaDraft)))
  assert.equal((await draft()).items.length, 4)
  assert((await draft()).items.every((o) => o.body === 'graphite'))
  await sample.reload()
  await ready(sample)
  assert.equal(await sample.locator('.line').count(), 4)
  await sample.locator('header .save').click()
  await by(sample, 'Сохранить копию').click()
  await sample.locator('nav').getByRole('button', { name: 'Проект', exact: true }).click()
  await by(sample, 'Мои проекты').click()
  await sample.locator('dialog .row small').filter({ hasText: 'Черновик' }).waitFor()
  assert.equal(await sample.locator('dialog .row').count(), 2)
  await sample.close()
  assert.deepEqual(await saved(web), original, 'Editing a room example overwrote original project')
  await by(web, 'Все модели').click()
  const models = web.locator('.models a')
  assert.equal(await models.count(), 16)
  await web.locator('.models img').evaluateAll(async (imgs) =>
    Promise.all(
      imgs.map((el) => {
        el.loading = 'eager'
        return el.decode()
      }),
    ),
  )
  await web.locator('.models b').first().waitFor()
  assert.equal(await web.locator('.models b').count(), 16)
  await by(web.locator('.groups'), 'Шкафы').click()
  assert.equal(await models.count(), 2)
  await by(web.locator('.groups'), 'Все').click()
  await web.getByLabel('Можно менять размеры').check()
  assert((await models.count()) > 0 && (await models.count()) < 16)
  assert.equal(await models.getByText('Готовая модель').count(), 0)
  await web.getByLabel('Сортировка').selectOption('cost')
  const prices = (await models.locator('b').allTextContents()).map((s) => Number(s.replace(/\D/g, '')))
  assert.deepEqual(
    prices,
    prices.slice().sort((a, b) => a - b),
  )
  await web.keyboard.press('Escape')

  const studio = web.locator('#studio')
  await studio.evaluate((el) => el.scrollIntoView())
  await web.locator('.trial-image.ready').waitFor()
  const quote = studio.locator('output')
  const firstPrice = await quote.textContent()
  await web.locator('#trial-width').fill('2400')
  await by(studio, 'Орех').click()
  assert.notEqual(await quote.textContent(), firstPrice)
  await by(studio, 'Открыть двери').click()
  await by(studio, 'Закрыть двери').waitFor()
  const angle = await studio.locator('.measure').getAttribute('style')
  await by(studio, 'Повернуть шкаф').click()
  await web.waitForFunction((a) => document.querySelector('.measure').getAttribute('style') !== a, angle)
  await shot(web, 'studio')
  const transferred = await popup(web, studio.locator('a'))
  assert.equal(transferred.url(), origin + '/configurator/?room=cabinet&finish=walnut&width=2400')
  await ready(transferred)
  assert.equal(await transferred.locator('.line').count(), 1)
  await transferred
    .locator('header')
    .getByText(await quote.textContent(), { exact: false })
    .waitFor()
  await transferred.close()
  assert.deepEqual(await saved(web), original)
  await by(web, 'Обзор конфигуратора').click()
  for (const v of ['План сверху', 'Наполнение', 'Комната в 3D']) {
    await by(web, v).click()
    await web.locator('.screen img').evaluate((el) => el.decode())
    await by(web, 'Увеличить превью').click()
    assert.equal(await web.locator('.screen img').getAttribute('alt'), v)
    await by(web, 'Уменьшить превью').click()
  }
  await web.keyboard.press('Escape')
  for (let i = 0; i < 4; i++) {
    await web.locator('.guide button').nth(i).click()
    assert.equal(await web.locator('.album>div').nth(i).getAttribute('class'), 'shown')
    assert.equal(await web.locator('#step-' + i).getAttribute('aria-hidden'), 'false')
  }
  await web.locator('#faq summary').last().click()
  assert(await web.locator('#faq details[open] p').isVisible())
  await web.locator('#ideas .arrows button').last().click()
  assert.equal(await web.locator('#ideas h3').textContent(), 'Кабинет')
  assert.equal(await web.locator('#ideas a').getAttribute('href'), '/configurator/?room=work')
  await by(web, 'Обзор конфигуратора').click()
  const page = await popup(web, web.locator('.overview-modal a'))
  assert.equal(page.url(), origin + '/configurator/')
  await ready(page)
  console.log('Landing, dialogs, catalog and new tabs OK')
  const initial = await saved(page)
  await page.locator('.line').first().click()
  await by(page, 'Редактировать отдельно').click()
  await by(page, 'В комнату').waitFor()
  await page.locator('header .save').click()
  const name = 'Шкаф и стол 42'
  await page.getByLabel('Название проекта').fill(name)
  await shot(page, 'handoff')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    by(page, 'Скачать проект').click(),
  ])
  assert.match(download.suggestedFilename(), /Шкаф и стол 42.*\.zip$/)
  const path = 'artifacts/project.zip'
  await download.saveAs(path)
  const files = unzipSync(readFileSync(path))
  assert.equal(Object.keys(files).length, 5)
  const source = JSON.parse(strFromU8(files['project.json']))
  assert.deepEqual(source, { ...initial, name })
  const info = strFromU8(files['specification.txt'])
  assert(
    info.includes(name) &&
      info.includes('Секция 1') &&
      info.includes('Предварительная стоимость') &&
      info.includes('Стена 1'),
  )
  writeFileSync('artifacts/specification.txt', info)
  for (const file of ['3d.png', '3d-reverse.png', 'plan.png']) {
    const data = Buffer.from(files[file])
    assert.equal(data.readUInt32BE(16), 1440)
    assert.equal(data.readUInt32BE(20), 1080)
    assert(data.length > 14000)
    writeFileSync('artifacts/' + file, data)
    const coverage = await web.evaluate(
      async (src) => {
        const img = new Image()
        img.src = src
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = 160
        canvas.height = 120
        const c = canvas.getContext('2d')
        c.drawImage(img, 0, 0, 160, 120)
        const pixels = c.getImageData(0, 0, 160, 120).data
        let changed = 0
        for (let i = 0; i < pixels.length; i += 4)
          if (
            Math.abs(pixels[i] - pixels[0]) +
              Math.abs(pixels[i + 1] - pixels[1]) +
              Math.abs(pixels[i + 2] - pixels[2]) >
            15
          )
            changed++
        return changed / (160 * 120)
      },
      'data:image/png;base64,' + data.toString('base64'),
    )
    console.log(file, Math.round(coverage * 100) + '%')
    assert(coverage > 0.24 && coverage < 0.85, file + ' framing')
  }
  assert.notDeepEqual(files['3d.png'], files['3d-reverse.png'])
  console.log('ZIP with description, editable project, 2 views and plan OK')
  await by(page, 'Отправить менеджеру').click()
  await shot(page, 'chats')
  for (const [messenger, address] of [
    ['Telegram', 'https://t.me/garun_web'],
    ['WhatsApp', 'https://wa.me/79964206569'],
  ]) {
    const [file, tab] = await Promise.all([
      page.waitForEvent('download'),
      popup(page, page.getByRole('link', { name: messenger, exact: true })),
    ])
    assert.equal(file.suggestedFilename(), download.suggestedFilename())
    assert.equal(await file.failure(), null)
    const url = new URL(tab.url())
    assert.equal(url.origin + url.pathname, address)
    assert(url.searchParams.get('text').includes('ZIP'))
    assert(!url.searchParams.get('text').includes(name))
    await tab.close()
  }
  assert.equal(destinations.length, 2)
  await page.keyboard.press('Escape')
  await by(page, 'В комнату').click()
  await page.locator('nav').getByRole('button', { name: 'Проект', exact: true }).click()
  await by(page, 'Новый проект').click()
  await by(page, 'Продолжить').click()
  assert.equal((await saved(page)).items.length, 0)
  await page.locator('nav').getByRole('button', { name: 'Проект', exact: true }).click()
  const input = page.locator('input[type=file]')
  await input.setInputFiles({
    name: 'invalid.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('abc'),
  })
  await page.getByText('Не удалось открыть проект.', { exact: false }).waitFor()
  assert.equal((await saved(page)).items.length, 0)
  await input.setInputFiles(path)
  // Reading the ZIP and scheduling autosave are asynchronous.
  await page.waitForFunction(
    (expected) => JSON.parse(localStorage.getItem('mebel:v1:auto'))?.name === expected,
    name,
  )
  const data = await saved(page)
  assert.equal(data.name, name)
  await model.close()
  assert.deepEqual(await saved(page), data, 'Closing unchanged preview should preserve newer autosave')
  assert.deepEqual(data.items, source.items)
  assert.equal(data.room.openings.length, 2)
  await page.reload()
  await ready(page)
  assert.deepEqual(await saved(page), data)
  console.log('Both simulated chats, invalid ZIP, import and reload OK')
  await web.context().close()
  const mobile = await session(true)
  await mobile.goto(origin)
  await mobile.locator('.hero .current').evaluate((el) => el.decode())
  await mobile.evaluate(() => document.fonts.ready)
  await shot(mobile, 'landing-mobile')
  for (const width of [320, 375, 390, 430, 768, 1024, 1280, 1920, 390]) {
    await mobile.setViewportSize({ width, height: 844 })
    assert(
      await mobile.evaluate(() => document.documentElement.scrollWidth === innerWidth),
      'Overflow at ' + width,
    )
    for (const pin of await mobile.locator('.pin').all()) {
      const b = await pin.boundingBox()
      assert(b.x >= 0 && b.x + b.width <= width, 'Clipped pin at ' + width)
    }
  }
  await mobile.locator('#studio').evaluate((el) => el.scrollIntoView())
  await mobile.locator('.trial-image.ready').waitFor()
  await mobile.locator('#trial-width').fill('1800')
  await by(mobile.locator('#studio'), 'Графит').tap()
  await by(mobile, 'Открыть двери').tap()
  assert.equal(
    await mobile.locator('#studio a').getAttribute('href'),
    '/configurator/?room=cabinet&finish=graphite&width=1800',
  )
  await by(mobile, 'Меню').click()
  await mobile.locator('nav a[href="#catalog"]').click()
  await mobile.locator('.collection button').nth(2).click()
  assert.equal(await mobile.locator('.groups [aria-pressed=true]').textContent(), 'Столы')
  assert(
    await mobile
      .locator('.groups button')
      .evaluateAll((tabs) => tabs.every((el) => el.scrollWidth <= el.clientWidth + 1)),
  )
  const editor = await popup(mobile, mobile.locator('.models a').first())
  await by(editor, 'Пропустить').click()
  await ready(editor)
  await by(editor, 'Добавить в комнату').waitFor()
  await editor.locator('header .save').click()
  await by(editor, 'Отправить менеджеру').click()
  await editor.locator('dialog .bundle').waitFor()
  await shot(editor, 'chats-mobile')
  assert(await editor.locator('dialog').evaluate((el) => el.scrollWidth === el.clientWidth))
  await editor.context().close()
  const noGL = await session(true)
  await noGL.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === 'webgl2' ? null : original.call(this, type, ...args)
    }
  })
  await noGL.goto(origin + '/#studio')
  await noGL.locator('.trial-image.failed').waitFor()
  assert(
    await noGL
      .locator('#studio')
      .evaluate(
        (el) =>
          Math.abs(el.getBoundingClientRect().top - document.querySelector('header').clientHeight) < 3,
      ),
  )
  const amount = await noGL.locator('#studio output').textContent()
  await noGL.locator('#trial-width').fill('1600')
  assert.notEqual(await noGL.locator('#studio output').textContent(), amount)
  await noGL.context().close()
  for (const phone of [false, true]) {
    const site = await session(phone)
    await site.emulateMedia({ reducedMotion: 'no-preference' })
    await site.goto(origin)
    const film = site.locator('video')
    const waitForPlay = async () =>
      site.waitForFunction(() => {
        const v = document.querySelector('video')
        return !v.paused && v.readyState >= 3 && v.currentTime > 0 && v.classList.contains('on')
      })
    await waitForPlay()
    const info = await film.evaluate((v) => [v.currentSrc, v.muted, v.loop, v.duration, v.videoWidth])
    assert.deepEqual(info, [
      origin + '/interiors/showroom' + (phone ? '-mobile' : '') + '.mp4',
      true,
      true,
      13,
      phone ? 900 : 1776,
    ])
    await by(site, 'Приостановить видео').click()
    assert(await film.evaluate((v) => v.paused))
    await by(site.locator('.hero'), 'Кашемир').click()
    assert.equal(
      await site.locator('.hero .primary').getAttribute('href'),
      '/configurator/?room=living&finish=sand',
    )
    await by(site, 'Воспроизвести видео').click()
    await waitForPlay()
    assert(await film.evaluate((v) => v.currentTime > 8))
    await film.evaluate((v) => {
      v.currentTime = 12.8
    })
    await site.waitForFunction(() => document.querySelector('video').currentTime < 1.6)
    await site.locator('.hero .samples button[aria-label="Орех"][aria-pressed=true]').waitFor()
    await by(site, 'Связаться').click()
    await site.waitForFunction(() => document.querySelector('video').paused)
    await site.keyboard.press('Escape')
    await waitForPlay()
    await site.evaluate(() =>
      scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
    )
    await site.waitForFunction(() => document.querySelector('video').paused)
    await site.context().close()
  }
  console.log('Autoplay, responsive sources, pause, finish selection, loop and offscreen suspension OK')
  assert.deepEqual(errors, [])
  console.log('Mobile layout, editor, archive and console OK')
} finally {
  await browser.close()
  await server.close()
}
