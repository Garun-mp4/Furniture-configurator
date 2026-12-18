import { readyToSkip } from './scene-ready.mjs'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { path as probe } from '@seankit/ffprobe'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
await mkdir('artifacts', { recursive: true })
const server = await preview({ preview: { port: 4252, host: '127.0.0.1', strictPort: true } })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
try {
  const errors = []
  for (const mobile of [false, true]) {
    const p = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1420, height: 884 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: mobile ? 'reduce' : 'no-preference',
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    p.setDefaultTimeout(9500)
    await p.goto('http://127.0.0.1:4252/configurator/?profile')
    const btn = (name) => p.getByRole('button', { name, exact: true }).first()
    const click = (name) => btn(name).click()
    const auto = btn('Рекомендуемое')
    const recommend = async () => {
      await auto.click()
      await p.locator('.light-auto[aria-busy=false][aria-pressed=true]:enabled').waitFor()
    }
    const snap = async (name) =>
      p.screenshot({ path: 'artifacts/' + name + (mobile ? '-mobile' : '') + '.png' })
    await readyToSkip(p)
    await click('Свет')
    const outside = p.getByRole('combobox', { name: 'За окном' })
    assert.equal(await outside.inputValue(), 'brooklyn')
    assert.equal(await outside.locator('option').count(), 5)
    // Hold the first calculation open. The rest of the panel must respond,
    // and a manual change must supersede the outstanding recommendation.
    const loader = '**/recommend.worker-*.js'
    await p.route(
      loader,
      (route) =>
        route.fulfill({
          contentType: 'text/javascript',
          body: 'self.onmessage = () => {}',
        }),
      { times: 1 },
    )
    await auto.click()
    await p.locator('.light-auto[aria-busy=true]:disabled').waitFor()
    assert.equal(await auto.innerText(), 'Подбираем свет…')
    assert.equal(
      await auto.locator('svg').evaluate((el) => getComputedStyle(el).animationName),
      mobile ? 'none' : 'lighting-spin',
    )
    await snap('light-loading')
    await p.getByLabel('Тип светильника').selectOption('spot')
    assert.equal(await auto.getAttribute('aria-busy'), 'true')
    await outside.selectOption('lake')
    assert(await auto.isEnabled())
    assert.equal(await outside.inputValue(), 'lake')
    for (const view of ['forest', 'night', 'brooklyn']) {
      await outside.selectOption(view)
      await p.waitForFunction(
        (name) =>
          performance.getEntriesByName(location.origin + '/interiors/views/' + name + '.webp').length >
          0,
        view,
      )
      assert.equal(await outside.inputValue(), view)
    }
    // Warm up the idle refinement pass, then check the expensive path:
    // going from one default fixture to a group must reuse GPU programs.
    await p.waitForTimeout(500)
    const canvas = p.locator('.stage canvas').first()
    const frames = await canvas.evaluate((el) => {
      const gl = el.getContext('webgl2')
      const link = gl.linkProgram
      gl.links = 0
      gl.linkProgram = function (program) {
        this.links++
        return link.call(this, program)
      }
      return el.stats().frames
    })
    await recommend()
    const result = await canvas.evaluate((el) => {
      const gl = el.getContext('webgl2')
      delete gl.linkProgram
      return { frames: el.stats().frames, links: gl.links }
    })
    assert(result.frames > frames)
    assert.equal(result.links, 0)
    assert((await p.locator('.light-map g').count()) >= 2)
    await snap('light')
    const map = p.locator('.light-map g').first()
    await map.scrollIntoViewIfNeeded()
    const lamp = await map.boundingBox()
    const xy = () => map.getAttribute('transform')
    const before = await xy()
    await p.mouse.move(lamp.x + lamp.width / 2, lamp.y + lamp.height / 2)
    await p.mouse.down()
    await p.mouse.move(lamp.x + lamp.width / 2 + 8, lamp.y + lamp.height / 2, { steps: 5 })
    await p.mouse.up()
    assert.notEqual(await xy(), before)
    await recommend()
    await click('Вечер')
    const contrast = p.getByRole('slider', { name: 'Контраст света', exact: true })
    await contrast.press('Home')
    await contrast.press('ArrowRight')
    await p.getByRole('slider', { name: 'Температура', exact: true }).press('ArrowRight')
    const value = await p.getByRole('slider', { name: 'Температура', exact: true }).inputValue()
    await recommend()
    await click('Мой свет')
    assert.equal(await contrast.inputValue(), '1')
    assert.equal(await p.getByRole('slider', { name: 'Температура', exact: true }).inputValue(), value)
    await p.getByLabel('Тип светильника').selectOption('spot')
    await p.locator('.lighting').getByRole('button', { name: 'Добавить', exact: true }).click()
    await p.getByRole('slider', { name: 'Направление' }).press('ArrowRight')
    await p.getByTitle('Дублировать светильник').click()
    await p.getByTitle('Удалить светильник').click()
    await p.locator('.lighting').getByRole('combobox').first().selectOption('city')
    await recommend()
    const recommended = Number(await contrast.inputValue())
    assert(recommended >= 49 && recommended < 75)
    if (mobile) await click('Вид сверху')
    const start = Date.now()
    await click('Сохранить проект')
    await p.waitForFunction(() => document.querySelector('.tour-actions button')?.disabled === false)
    if (mobile) await click('Воспроизвести')
    await p.waitForFunction(
      () => parseFloat(document.querySelector('.tour-time')?.style.transform.split('(')[1]) > 0,
    )
    const latency = Date.now() - start
    console.log({ mobile, latency })
    assert(latency < 5000)
    await click('Пауза')
    const layout = await p.locator('dialog').evaluate((dialog) => {
      const screen = dialog.querySelector('.tour-screen').getBoundingClientRect()
      const box = dialog.getBoundingClientRect()
      const close = dialog.querySelector('h2 button').getBoundingClientRect()
      return {
        top: screen.top - box.top,
        width: screen.width - box.width,
        ratio: screen.width / screen.height,
        overflow: dialog.scrollWidth - dialog.clientWidth,
        overlay: close.top >= screen.top && close.bottom <= screen.bottom && close.right <= screen.right,
      }
    })
    assert(Math.abs(layout.top) <= 1 && Math.abs(layout.width) <= 1)
    assert(Math.abs(layout.ratio - 20 / 9) < 0.02)
    assert(layout.overlay && !layout.overflow)
    await snap('tour')
    const download = async (name, file) => {
      const [d] = await Promise.all([p.waitForEvent('download', { timeout: 120000 }), click(name)])
      await d.saveAs('artifacts/' + file)
    }
    await download('Скачать проект', 'tour.zip')
    const zip = unzipSync(await readFile('artifacts/tour.zip'))
    const project = JSON.parse(
      new TextDecoder().decode(zip[Object.keys(zip).find((n) => n.endsWith('.json'))]),
    )
    assert.equal(project.lighting.mode, 'auto')
    assert.equal(project.lighting.contrast, recommended)
    assert.equal(project.lighting.outside, 'city')
    if (!mobile) {
      await click('Скачать видео')
      await p.getByRole('button', { name: /Отменить ·/ }).click()
      await download('Скачать видео', 'tour.mp4')
      const data = JSON.parse(
        execFileSync(probe, ['-v', 'error', '-show_streams', '-of', 'json', 'artifacts/tour.mp4']),
      ).streams[0]
      console.log(data.codec_name, data.width, data.height, data.nb_frames, data.duration)
      assert.equal(data.codec_name, 'h264')
      assert.equal(data.width, 1920)
      assert.equal(data.height, 864)
      assert.equal(data.nb_frames, '288')
    }
    await p.keyboard.press('Escape')
    await p.locator('dialog').waitFor({ state: 'hidden' })
    if (!mobile) {
      const samples = [],
        textures = []
      for (let i = 0; i < 20; i++) {
        const then = Date.now()
        await click('Сохранить проект')
        await p.waitForFunction(
          () => parseFloat(document.querySelector('.tour-time')?.style.transform.split('(')[1]) > 0,
        )
        samples.push(Date.now() - then)
        await p.keyboard.press('Escape')
        await p.locator('dialog').waitFor({ state: 'hidden' })
        await p.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        )
        textures.push(
          await p
            .locator('.stage canvas')
            .first()
            .evaluate((c) => c.stats().textures),
        )
      }
      const p95 = samples.sort((a, b) => a - b)[18]
      console.log({ p95, textures })
      assert(p95 <= 5000)
      assert(textures.at(-1) <= textures[0] + 1)
    }
    await p.reload()
    await click('Свет')
    assert.equal(await p.locator('.lighting').getByRole('combobox').first().inputValue(), 'city')
    await p.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
