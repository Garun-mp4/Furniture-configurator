import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const output = 'artifacts/light-round-2'
if (process.argv[2]) {
  const { round, id, votes, order } = JSON.parse(await readFile(process.argv[2], 'utf8'))
  assert.equal(round, 2, 'Нужен файл второго раунда')
  assert.match(id, /^[a-f0-9]{16}$/)
  const { stats } = JSON.parse(await readFile(output + '/' + id + '.json', 'utf8'))
  assert(
    Array.isArray(votes) && votes.length === stats.length && votes.every((v) => [-1, 0, 1].includes(v)),
  )
  assert(Array.isArray(order) && order.length === stats.length && order.every((v) => [0, 1].includes(v)))
  const count = (v) => votes.filter((x) => x === v).length
  const decisive = count(1) + count(-1)
  console.table(
    stats.map(([a, b], i) => ({
      Комната: i + 1,
      Выбор: ['Базовый', 'Одинаково', 'Рекомендуемое'][votes[i] + 1],
      Ламп: b.light.lamps.length,
      'Изменение яркости': (b.mean - a.mean).toFixed(1),
    })),
  )
  console.log({
    id,
    base: count(-1),
    auto: count(1),
    ties: count(0),
    winRate: decisive ? count(1) / decisive : null,
  })
  process.exit(0)
}

async function checkStudy(browser, file, id) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 840 } })
  page.setDefaultTimeout(5000)
  await page.goto(pathToFileURL(file).href)
  const click = (selector) => page.locator(selector).click()
  await click('#zoom')
  await click('#b')
  assert(
    await page.evaluate(
      () => document.querySelector('dialog img').src === document.querySelectorAll('.choice img')[1].src,
    ),
  )
  await click('#close')
  await click('#tie')
  await page.reload()
  assert.equal(await page.locator('#counter').innerText(), '2 из 20')
  await click('#back')
  await page.setViewportSize({ width: 375, height: 812 })
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  for (let i = 0; i < 20; i++) {
    await page.evaluate(async () =>
      Promise.all([...document.querySelectorAll('.choice img')].map((img) => img.decode())),
    )
    await page.keyboard.press(['1', '2', '0'][i % 3])
  }
  const [fileDownload] = await Promise.all([page.waitForEvent('download'), click('#save')])
  const result = JSON.parse(await readFile(await fileDownload.path(), 'utf8'))
  assert.equal(result.id, id)
  assert.deepEqual(
    result.votes,
    Array.from({ length: 20 }, (_, i) => (i % 3 === 2 ? 0 : result.order[i] ^ (i % 3) ? 1 : -1)),
  )
  await page.close()
}

const server = await createServer({
  server: { port: 4254, host: '127.0.0.1', strictPort: true, hmr: false },
})
await server.listen()
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 840 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  await p.goto('http://127.0.0.1:4254/configurator/')
  await p.getByRole('button', { name: 'Пропустить', exact: true }).click()
  await p.evaluate(async () => {
    const { useStore } = await import('/src/core/store.ts')
    useStore.setState({ quality: 'Высокое' })
    await import('/scripts/light-interiors.js')
  })
  await p.waitForLoadState('networkidle')
  const rows = await p.evaluate(async () => (await import('/scripts/light-interiors.js')).capture())
  assert.deepEqual(errors, [])
  assert.equal(rows.length, 20)
  const images = rows.map((pair) => pair.map((v) => v.image))
  const id = createHash('sha256').update(JSON.stringify(images)).digest('hex').slice(0, 16)
  const stats = rows.map((pair) => pair.map(({ image, ...rest }) => rest))
  const delta = stats.map(([a, b]) => Math.abs(a.mean - b.mean))
  console.log(
    id,
    'mean absolute difference',
    delta.reduce((a, b) => a + b) / delta.length,
    'max',
    Math.max(...delta),
  )
  await mkdir(output, { recursive: true })
  await writeFile(output + '/' + id + '.json', JSON.stringify({ id, stats }, null, 2))
  const template = await readFile('scripts/light-round.html', 'utf8')
  await writeFile(output + '/index.html', template.replace('/*DATA*/', JSON.stringify({ id, images })))
  await checkStudy(browser, output + '/index.html', id)
} finally {
  await browser.close()
  await server.close()
}
