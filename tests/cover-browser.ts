import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { platform } from './platform-fixture'
import { mkdirSync } from 'node:fs'

const origin = 'http://127.0.0.1:3219'
const f = await platform(':memory:', origin)
await f.app.listen({ host: '127.0.0.1', port: 3219 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const root = 'artifacts/astra/' + (process.argv[2] || 'current')
mkdirSync(root, { recursive: true })
try {
  console.log(browser.version())
  for (let i = 0; i < 3; i++) {
    const p = await browser.newPage({ viewport: { width: 360, height: 780 }, hasTouch: true })
    const session = await p.context().newCDPSession(p)
    await session.send('Network.enable')
    await session.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 100,
      downloadThroughput: 200000,
      uploadThroughput: 100000,
    })
    await p.goto(origin + '/business', { waitUntil: 'domcontentloaded' })
    await p.locator('.pf-intro h1').waitFor()
    assert.equal(await p.getByRole('dialog').count(), 0)
    const wait = async (file: string) =>
      p.waitForFunction((file) => {
        const img = document.querySelector<HTMLImageElement>('.pf-cover img.current')
        return (
          img?.src.includes('forma-' + file + '.webp') &&
          img.complete &&
          img.naturalWidth &&
          getComputedStyle(img).opacity === '1'
        )
      }, file)
    await wait('walnut')
    await p.locator('.pf-cover img.current').evaluate(async (img) => {
      await (img as HTMLImageElement).decode()
      await new Promise((resolve) => requestAnimationFrame(resolve))
    })
    const ready = await p.evaluate(() => performance.now())
    await p.waitForLoadState('networkidle')
    const bytes = () =>
      p.evaluate(() =>
        performance
          .getEntriesByType('resource')
          .filter((e) => e.name.includes('/forma-') && e.name.endsWith('.webp'))
          .map((e) => (e as PerformanceResourceTiming).encodedBodySize),
      )
    const initial = await bytes()
    if (!i) await p.screenshot({ path: root + '/cover.png' })
    const links = await p.locator('header a:visible').allTextContents()
    const start = await p.evaluate(() => performance.now())
    await p.getByRole('button', { name: 'Ясень' }).tap()
    await wait('ash')
    const change = (await p.evaluate(() => performance.now())) - start
    console.log({ initial, ready, change, links, total: await bytes() })
    assert.equal(initial.length, 1)
    assert(initial[0] < 50000)
    assert.equal((await bytes()).length, 2)
    if (!i) {
      const menu = p.getByRole('button', { name: 'Разделы страницы' })
      await menu.focus()
      await p.keyboard.press('Enter')
      await p.keyboard.press('Tab')
      assert.equal(await p.locator('#business-sections a:focus').innerText(), 'Возможности')
      await p.keyboard.press('Escape')
      assert.equal(await menu.getAttribute('aria-expanded'), 'false')
      assert(await menu.evaluate((e) => document.activeElement === e))
      await p.emulateMedia({ reducedMotion: 'reduce' })
      for (const [name, target] of [
        ['Возможности', 'features'],
        ['Тариф', 'pricing'],
      ]) {
        await menu.tap()
        await p.screenshot({ path: root + '/menu.png' })
        await p.getByRole('link', { name, exact: true }).tap()
        await p.waitForURL('**#' + target)
        assert.equal(await menu.getAttribute('aria-expanded'), 'false')
        assert.equal(await p.evaluate(() => document.activeElement?.id), target)
        await p.goBack()
        await p.waitForFunction(() => scrollY === 0)
      }
      const sand = p.getByRole('button', { name: 'Песок' })
      await p.route('**/forma-sand*.webp', (route) => route.abort(), { times: 1 })
      await sand.tap()
      await p.getByText('Ошибка', { exact: true }).waitFor()
      await wait('ash')
      await sand.tap()
      await wait('sand')
      const graphite = p.getByRole('button', { name: 'Графит' })
      await graphite.tap()
      await wait('sand')
      await p.getByRole('button', { name: 'Орех' }).tap()
      await wait('walnut')
      await p.setViewportSize({ width: 740, height: 360 })
      assert(
        await p
          .locator('.pf-cover .pf-primary')
          .evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
      )
      await p.screenshot({ path: root + '/landscape.png' })
      const tour = p.locator('.pf-tour')
      for (const name of ['Комната', 'Наполнение', 'План']) {
        await tour.getByRole('button', { name, exact: true }).tap()
        const image = tour.getByAltText('Редактор Forma. ' + name)
        await image.scrollIntoViewIfNeeded()
        const cropped = await image.evaluate(async (el: HTMLImageElement) => {
          await el.decode()
          const { width, height } = el.getBoundingClientRect()
          const scale = Math.max(width / el.naturalWidth, height / el.naturalHeight)
          return Math.max(el.naturalWidth * scale - width, el.naturalHeight * scale - height)
        })
        assert(cropped < 1, name + ' — снимок не помещается в рамку')
      }
    }
    await p.close()
    assert(ready > 0 && change > 0)
  }
} finally {
  await browser.close()
  await f.close()
}
