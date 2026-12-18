import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { preview } from 'vite'
import { readyToSkip } from '../tests/scene-ready.mjs'

// Use the built editor with an empty browser profile, never a saved customer project.
const server = await preview({ preview: { host: '127.0.0.1', port: 4196 } })
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const menu = (name) => page.locator('.left .menu').filter({ hasText: name }).click()
  const fill = async (name, value) => {
    const field = page.getByRole('spinbutton', { name, exact: true })
    await field.fill(String(value))
    await field.press('Enter')
  }
  const capture = async () => {
    await page.mouse.move(0, 0)
    await page.locator('.toast').waitFor({ state: 'hidden', timeout: 6000 })
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((image) => image.decode()))
    })
    // Let the camera, lighting and autosave settle after each interaction.
    await page.waitForFunction(() => {
      const canvas = document.querySelector('.stage canvas')
      return canvas.stats().frames > 1 && !canvas.getContext('webgl2').isContextLost()
    })
    await page.waitForTimeout(1000)
    assert.equal(await page.locator('.toast, dialog[open]').count(), 0)
    return page.screenshot({ animations: 'disabled' })
  }

  await page.goto(server.resolvedUrls.local[0] + 'configurator/?profile')
  await readyToSkip(page)
  await page.locator('.line').nth(3).waitFor()
  const workspace = await capture()

  await page.locator('.line').first().click()
  await click('Наполнение')
  await click('Увеличить · Полки')
  await click('Увеличить · Ящики')
  const inside = await capture()

  await click('Комната')
  await menu('Форма комнаты')
  await click('Г-образная')
  await page.locator('.edge-row').nth(5).waitFor()
  const plan = await capture()

  await click('Проект')
  await click('Новый проект')
  await click('Продолжить')
  await menu('Стены и углы')
  await page.locator('.edge-row').first().click()
  await click('Добавить нишу')
  await fill('Ширина', 2000)
  await fill('Глубина', 670)
  await click('Готово')
  await page.locator('.card').first().click()
  await click('Добавить в комнату')
  await fill('Зазор с каждой стороны', 20)
  await click('Подогнать размер')
  const niche = await capture()
  assert.deepEqual(errors, [])

  for (const [name, png] of Object.entries({ workspace, inside, plan, niche })) {
    await writeFile('docs/' + name + '.png', png)
    if (name === 'niche') continue
    const view = name === 'workspace' ? 'room' : name
    await sharp(png)
      .webp({ quality: 92, effort: 6 })
      .toFile('public/interiors/preview-' + view + '.webp')
  }
} finally {
  await browser?.close()
  await server.close()
}
