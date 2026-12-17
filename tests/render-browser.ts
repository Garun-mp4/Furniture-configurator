import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium, type Page } from 'playwright'
import { platform } from './platform-fixture'
import {
  calibrate,
  upload,
  makeLimitModel,
  readyProduct,
  publishDraft,
  testPhoto,
  testMovie,
} from './media-fixture'
import { processAsset } from '../server/assetWorker'
import { block } from '../src/platform/schema'
import { day } from '../server/config'

const root = 'artifacts/saas',
  origin = 'http://127.0.0.1:3191'
mkdirSync(root, { recursive: true })
const f = await platform(':memory:', origin)
const a = await f.company(1)
await f.app.listen({ host: '127.0.0.1', port: 3191 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const mobile = await browser.newPage({
  viewport: { width: 360, height: 740 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
  reducedMotion: 'reduce',
})
const faults: string[] = []
mobile.setDefaultTimeout(15500)
mobile.on('pageerror', (e) => {
  faults.push(e.message)
  console.log(e.message)
})
mobile.on('console', (m) => {
  if (m.type() === 'error') console.log(m.text().slice(0, 200))
})
const shot = async (name: string, p: Page = mobile) => {
  await p.screenshot({ path: root + '/' + name + '.png', scale: 'css' })
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Горизонтальный скролл ' + name,
  )
}
const button = (name: string) => mobile.getByRole('button', { name, exact: true }).first()
const scene = mobile.locator('canvas[aria-label="Трёхмерная комната"]')
try {
  for (const name of [
    ...['brooklyn', 'tree', 'forest', 'city', 'lake', 'night'].map((v) => 'views/' + v),
    ...['wood', 'grain-normal', 'grain-rough'].map((v) => 'materials/' + v),
  ]) {
    const response = await mobile.request.get(origin + '/interiors/' + name + '.webp')
    assert.equal(response.status(), 200)
    assert.match(response.headers()['content-type'], /^image\/webp/)
  }
  const cdp = await mobile.context().newCDPSession(mobile)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 3 })
  const bytes = await makeLimitModel()
  const { id } = await upload(a, 'limit.glb', bytes)
  await processAsset(f.db)
  await calibrate(a, id)
  await processAsset(f.db)
  const prod = readyProduct(id)
  prod.name = 'Модуль Сфера'
  a.draft.products.unshift(prod)
  await publishDraft(a, 2)
  const base = origin + '/s/' + a.slug
  const path = '**/media/' + id + '/web'
  const edit = base + '/edit?profile=1&item=' + prod.id
  let fail = true,
    requests = 0
  await mobile.route(path, async (route) => {
    requests++
    if (fail) return route.abort('failed')
    return route.continue()
  })
  await mobile.goto(edit)
  await button('Пропустить').click()
  await button('Повторить загрузку').waitFor()
  await shot('asset-issue')
  const start = Date.now()
  fail = false
  await button('Повторить загрузку').click()
  await mobile.locator('canvas[data-assets=ready]').waitFor()
  const time = Date.now() - start
  await button('Добавить в комнату').click()
  await mobile.locator('canvas[data-assets=ready]').waitFor()
  await mobile.getByText('25 500 ₽', { exact: false }).first().waitFor()
  await shot('limit-360')
  const stats = () =>
    scene.evaluate((el) =>
      (
        el as unknown as {
          stats: () => {
            models: number
            triangles: number
            textures: number
            geometries: number
            calls: number
          }
        }
      ).stats(),
    )
  const baseline = await stats()
  assert(baseline.triangles >= 120000)
  await mobile.setViewportSize({ width: 740, height: 360 })
  await shot('limit-740')
  await mobile.setViewportSize({ width: 768, height: 1024 })
  await shot('limit-768')
  await scene.evaluate((el) => {
    const gl = (el as HTMLCanvasElement).getContext('webgl2')!
    const ext = gl.getExtension('WEBGL_lose_context')!
    el.addEventListener('webglcontextlost', () => setTimeout(() => ext.restoreContext(), 300), {
      once: true,
    })
    ext.loseContext()
  })
  await mobile.locator('canvas[data-lost=true]').waitFor()
  await mobile.locator('canvas[data-lost=true]').waitFor({ state: 'detached' })
  await mobile.waitForFunction(
    () =>
      document.querySelector<HTMLCanvasElement>('canvas[aria-label="Трёхмерная комната"]')?.dataset
        .assets === 'ready' &&
      ((
        document.querySelector('canvas[aria-label="Трёхмерная комната"]') as unknown as {
          stats: () => { triangles: number }
        }
      )?.stats()?.triangles || 0) >= 120000,
  )
  const restored = await stats()
  assert.equal(restored.models, 1)
  assert(restored.geometries <= baseline.geometries + 4)
  assert(restored.textures <= baseline.textures + 4)
  assert(requests >= 3)
  await mobile.reload()
  await mobile.locator('canvas[data-assets=ready]').waitFor()
  assert.equal((await stats()).models, 1)
  assert.equal(await button('Добавить в комнату').count(), 0)
  await button('Свет').click()
  await button('Рекомендуемое').click()
  await mobile.locator('.light-auto[aria-busy=false][aria-pressed=true]').waitFor()
  await mobile.locator('.light-map').waitFor()
  await button('Сохранить проект').click()
  await mobile.locator('.tour button[title="Воспроизвести"]:enabled').waitFor()
  await shot('light-model')
  await mobile.keyboard.press('Escape')
  await mobile.locator('dialog').waitFor({ state: 'hidden' })
  await button('Проект').click()
  await mobile.getByText('25 500 ₽', { exact: false }).first().waitFor()
  console.log(
    'PASS 120k, 2048px texture, 3x CPU mobile emulation, retry and context restore',
    JSON.stringify({ time, requests, baseline, restored }),
  )
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  const op = await f.owner()
  await op.renew()
  await op.call('control/manage', {
    company: a.id,
    action: 'atelier',
    reason: 'Одобрен макет',
    confirm: true,
  })
  const photo = await upload(a, 'cover.jpg', await testPhoto())
  await processAsset(f.db)
  const movie = await upload(a, 'cover.mp4', testMovie())
  await processAsset(f.db)
  const hero = a.draft.blocks[0]
  Object.assign(hero, {
    mode: 'video',
    media: movie.id,
    poster: photo.id,
    products: [prod.id],
    frames: [
      { time: 0, finish: 'oak' },
      { time: 1, finish: 'walnut' },
    ],
  })
  a.draft.blocks.splice(1, 0, {
    ...block('atelier'),
    title: 'Коллекция для гостиной',
    subtitle: 'Форма и материалы',
    media: photo.id,
  })
  const old = (await a.site()).release
  await publishDraft(a, 3)
  await mobile.setViewportSize({ width: 360, height: 740 })
  await mobile.goto(base)
  await mobile.locator('.pf-atelier [data-kind=atelier]').waitFor()
  const video = mobile.locator('video')
  await video.waitFor()
  await mobile.locator('[data-kind=hero]').getByRole('button', { name: 'Орех' }).click()
  await mobile.waitForFunction(
    () => Math.abs((document.querySelector('video')?.currentTime || 0) - 1) < 0.06,
  )
  await shot('video-hero')
  const url = await mobile.locator('[data-kind=hero] a').first().getAttribute('href')
  assert(url?.includes('finish=walnut'))
  await mobile.goto(origin + url)
  await mobile.locator('canvas[data-assets=ready]').waitFor()
  await mobile.getByText('27 050 ₽', { exact: false }).first().waitFor()
  await a.call(a.path + '/site', { revision: 4, action: 'rollback', source: old })
  await mobile.goto(base)
  await mobile.locator('[data-kind=hero] canvas').waitFor()
  assert.equal(await mobile.locator('video').count(), 0)
  assert.deepEqual(faults, [])
  console.log('PASS custom theme, actual MP4 frame to GLB finish and rollback')
} catch (e) {
  console.log((await mobile.locator('body').innerText()).slice(-1400))
  await mobile.screenshot({ path: root + '/failed-render.png', scale: 'css' })
  throw e
} finally {
  await browser.close()
  await f.close()
}
