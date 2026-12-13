import { chromium } from 'playwright'
import { preview } from 'vite'
import { unzipSync, strFromU8 } from 'fflate'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'

mkdirSync('artifacts', { recursive: true })
const origin = 'http://127.0.0.1:4196'
const { tsImport } = await import('tsx/esm/api')
const { manager } = await tsImport('../server/telegram.ts', import.meta.url)
const deliveries = []
const testApi = manager(
  { TELEGRAM_BOT_TOKEN: '123:fake', TELEGRAM_CHAT_ID: '999' },
  async (url, { body }) => {
    deliveries.push({ url, body })
    return Response.json(
      deliveries.length === 1 ? { ok: false } : { ok: true, result: { message_id: 123 } },
    )
  },
)
const offline = manager({})
let online = false
const server = await preview({
  configFile: false,
  plugins: [
    {
      name: 'test-delivery',
      enforce: 'pre',
      configurePreviewServer(s) {
        s.middlewares.use('/api/project', (req, res) => {
          void (online ? testApi : offline)(req, res)
        })
      },
    },
  ],
  preview: { host: '127.0.0.1', port: 4196, strictPort: true },
})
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
      if (m.type() === 'error') {
        if (
          m.location().url === origin + '/api/project' &&
          m.text().includes('502 (Bad Gateway)') &&
          deliveries.length === 1
        )
          return
        errors.push(m.text())
      }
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
  await shot(web, 'landing')
  await by(web, 'Связаться').click()
  const messages = web.locator('dialog .chats a')
  assert.equal(await messages.count(), 2)
  assert((await messages.first().getAttribute('href')).startsWith('https://t.me/garun_web?text='))
  assert((await messages.last().getAttribute('href')).startsWith('https://wa.me/79964206569?text='))
  await web.keyboard.press('Escape')
  await web.locator('.hero .arrows button').nth(1).click()
  await web.locator('img.current[src$="sleep.webp"]').waitFor()
  await web.locator('button.pin').first().click()
  const model = await popup(web, web.locator('dialog .models a').first())
  assert.equal(model.url(), origin + '/configurator/?model=swing')
  await by(model, 'Добавить в комнату').waitFor()
  assert.equal((await saved(model)).items.length, 4)

  await by(web, 'Закрыть').click()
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
  await web.keyboard.press('Escape')
  for (const v of ['План сверху', 'Наполнение', 'Комната в 3D']) {
    await by(web, v).click()
    await web.locator('.screen img').evaluate((el) => el.decode())
    await by(web, 'Увеличить превью').click()
    assert.equal(await web.locator('dialog h2').textContent(), v)
    await web.keyboard.press('Escape')
  }
  await web.locator('#faq summary').last().click()
  assert(await web.locator('#faq details[open] p').isVisible())
  await web.locator('#reviews .arrows button').last().click()
  assert((await web.locator('figcaption').textContent()).includes('Михаил'))
  const page = await popup(web, web.locator('#studio a'))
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
  await page.locator('nav button').nth(3).click()
  await by(page, 'Новый проект').click()
  await by(page, 'Продолжить').click()
  assert.equal((await saved(page)).items.length, 0)
  await page.locator('nav button').nth(3).click()
  const input = page.locator('input[type=file]')
  await input.setInputFiles({
    name: 'invalid.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('abc'),
  })
  await page.getByText('Не удалось открыть проект.', { exact: false }).waitFor()
  assert.equal((await saved(page)).items.length, 0)
  await input.setInputFiles(path)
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
  online = true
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
  await by(mobile, 'Меню').click()
  await mobile.locator('nav a[href="#catalog"]').click()
  await mobile.locator('.collection button').nth(2).click()
  const editor = await popup(mobile, mobile.locator('.models a').first())
  await ready(editor)
  await by(editor, 'Добавить в комнату').waitFor()
  await editor.locator('header .save').click()
  await by(editor, 'Отправить менеджеру').click()
  await editor.locator('dialog .bundle').waitFor()
  await shot(editor, 'chats-mobile')
  assert(await editor.locator('dialog').evaluate((el) => el.scrollWidth === el.clientWidth))
  const send = by(editor, 'Отправить проект')
  const field = editor.getByLabel('Телефон или Telegram для ответа')
  await field.fill('не номер')
  assert(await send.isDisabled())
  await field.fill('@test_reply')
  const failed = editor.waitForResponse(
    (r) => r.url() === origin + '/api/project' && r.request().method() === 'POST',
  )
  await send.click()
  assert.equal((await failed).status(), 502)
  await editor.locator('dialog [role=alert]').waitFor()
  await send.click()
  await editor.getByRole('heading', { name: 'Проект отправлен' }).waitFor()
  assert.equal(deliveries.length, 2)
  const { url, body } = deliveries[1]
  assert.equal(url, 'https://api.telegram.org/bot123:fake/sendDocument')
  assert.equal(body.get('chat_id'), '999')
  assert(body.get('caption').includes('@test_reply'))
  const received = unzipSync(new Uint8Array(await body.get('document').arrayBuffer()))
  assert.deepEqual(Object.keys(received).sort(), Object.keys(files).sort())
  assert.equal(JSON.parse(strFromU8(received['project.json'])).items.length, 4)
  console.log('Telegram test API received contact and five files, retry OK')
  await editor.context().close()
  assert.deepEqual(errors, [])
  console.log('Mobile layout, editor, archive and console OK')
} finally {
  await browser.close()
  await server.close()
}
