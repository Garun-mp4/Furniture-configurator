import { chromium } from 'playwright'
import { platform } from './platform-fixture'
import { prepareShowcase } from '../src/platform/showcase'
import assert from 'node:assert/strict'
const origin = 'http://127.0.0.1:3269'
const f = await platform(':memory:', origin)
const a = await f.company(1)
const { patch, blocks } = prepareShowcase(a.draft)
await a.call(a.path + '/draft', { draft: { ...a.draft, ...patch, blocks }, revision: 2 }, 200, {}, 'PUT')
await a.call(a.path + '/site', { action: 'publish', revision: 3 })
await f.app.listen({ host: '127.0.0.1', port: 3269 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
try {
  const shop = '/s/' + a.slug
  for (const route of [
    shop,
    shop + '/form?item=' + a.draft.products[0].id,
    shop + '/edit?profile&item=' + a.draft.products[0].id,
    '/configurator/?profile',
  ]) {
    const scene = route.includes('profile')
    const desktop = route.startsWith('/configurator')
    const page = await browser.newPage({
      viewport: desktop ? { width: 1600, height: 940 } : { width: 390, height: 844 },
      hasTouch: !desktop,
      isMobile: !desktop,
      deviceScaleFactor: desktop ? 1 : 2,
    })
    await page.addInitScript(`{
      const original=HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext=function(...args){
        const start=performance.now()
        const value=Reflect.apply(original,this,args)
        if(args[0]==='webgl2'&&value)performance.measure('webgl',{start})
        return value
      }
    }`)
    const session = await page.context().newCDPSession(page)
    await session.send('Network.enable')
    const types = new Map<string, string>()
    const bytes: Record<string, number> = {}
    session.on('Network.responseReceived', (r) => types.set(r.requestId, r.type))
    session.on('Network.loadingFinished', (r) => {
      const type = types.get(r.requestId) || 'other'
      bytes[type] = (bytes[type] || 0) + r.encodedDataLength
    })
    for (const run of ['cold', 'warm']) {
      for (const k in bytes) delete bytes[k]
      await page.goto(origin + route, { waitUntil: 'domcontentloaded' })
      const input = page
        .locator('button:visible:not(:disabled),input:visible:not(:disabled),a:visible')
        .first()
      await input.waitFor()
      const first = await page.evaluate(() => Math.round(performance.now()))
      if (scene) {
        if (run === 'cold' && desktop)
          await page.getByRole('button', { name: 'Пропустить', exact: true }).click()
        await page.waitForFunction(() =>
          Array.from(document.querySelectorAll('canvas')).some((c: any) => c.stats?.().frames > 1),
        )
      }
      const ready = await page.evaluate(() => Math.round(performance.now()))
      const webgl = await page.evaluate(() =>
        performance
          .getEntriesByName('webgl')
          .map((m) => [Math.round(m.startTime), Math.round(m.duration)]),
      )
      await page.waitForTimeout(4600)
      const total = Object.values(bytes).reduce((a, b) => a + b, 0)
      console.log(JSON.stringify({ route: route.split('?')[0], run, first, ready, webgl, total, bytes }))
      assert(first > 0 && total > 0)
    }
    await page.close()
  }
} finally {
  await browser.close()
  await f.close()
}
