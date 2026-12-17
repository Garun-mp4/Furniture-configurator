import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

// Reproducible offline experiment, only synthetic rooms. Pairwise human
// judgements can replace the automatic image metric on the next run.
const votes = process.argv[2] ? JSON.parse(await readFile(process.argv[2], 'utf8')) : null
const server = await createServer({ server: { port: 4254, host: '127.0.0.1', strictPort: true } })
await server.listen()
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
try {
  await mkdir('artifacts', { recursive: true })
  const p = await browser.newPage({ viewport: { width: 1280, height: 840 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto('http://127.0.0.1:4254/configurator/')
  await p.getByRole('button', { name: 'Пропустить', exact: true }).click()
  await p.waitForLoadState('networkidle')
  const rows = await p.evaluate(async () => {
    const { make } = await import('/src/core/catalog.ts')
    const { emptyRoom } = await import('/src/core/model.ts')
    const { replace } = await import('/src/core/store.ts')
    const { openTour } = await import('/src/scene/presentation.ts')
    const { schemes, lighting } = await import('/src/core/lighting.ts')
    const c = document.createElement('canvas')
    c.width = 640
    c.height = 360
    const ctx = c.getContext('2d', { willReadFrequently: true })
    const data = []
    const tick = () => new Promise((resolve) => requestAnimationFrame(resolve))
    for (let i = 0; i < 20; i++) {
      const w = 3400 + i * 106,
        d = 3700 + (i % 5) * 360
      const room = emptyRoom(w, d)
      if (i % 4)
        room.openings = [
          {
            id: 'win',
            type: 'window',
            wall: i % 2 ? 'left' : 'right',
            offset: 500,
            w: 1200 + i * 30,
            h: 1600,
            sill: 700,
          },
        ]
      const item = make(['swing', 'desk', 'dresser', 'coupe', 'rack'][Math.floor(i / 4)])
      item.x = ((i % 3) - 1) * 300
      item.z = -d / 2 + item.d / 2 + 30
      item.decor = true
      const project = { version: 2, name: 'Свет', room, items: [item] }
      const variants = schemes(project)
      const pair = []
      for (const light of [lighting(project), variants[0].light]) {
        replace({ ...project, lighting: light }, true)
        await tick()
        await tick()
        const stage = openTour()
        stage.paint(c, 1)
        const pixels = ctx.getImageData(160, 70, 320, 220).data
        let sum = 0,
          sq = 0,
          clipped = 0
        const count = pixels.length / 4
        for (let j = 0; j < pixels.length; j += 4) {
          const y = (pixels[j] * 0.2126 + pixels[j + 1] * 0.7152 + pixels[j + 2] * 0.0722) / 255
          sum += y
          sq += y * y
          if (y < 0.08 || y > 0.965) clipped++
        }
        const mean = sum / count,
          sd = Math.sqrt(Math.max(0, sq / count - mean ** 2))
        const quality = sd - Math.abs(mean - 0.64) * 0.35 - clipped / count
        const power = light.power / 100
        const features = [
          power,
          light.lamps.length / 3,
          light.daylight / 100,
          light.lamps.reduce((s, l) => s + Math.abs(l.x - item.x) / w, 0),
          light.lamps.reduce((s, l) => s + Math.abs(l.z - item.z) / d, 0),
          (power * light.lamps.length * 1e6) / (w * d),
          light.kelvin / 7000,
        ]
        pair.push({ quality, features, image: c.toDataURL('image/jpeg', 0.89) })
        stage.release()
      }
      data.push(pair)
    }
    return data
  })
  assert.deepEqual(errors, [])
  const set = rows.flatMap(([a, b], i) => {
    const label = votes ? votes[i] : Math.sign(b.quality - a.quality)
    return label === 1 || label === -1
      ? [{ x: b.features.map((v, j) => v - a.features[j]), label, i }]
      : []
  })
  const w = rows[0][0].features.map(() => 0)
  const predict = (x) => x.reduce((s, v, i) => s + v * w[i], 0)
  // Hold out an entire product family, including all its room sizes.
  for (let epoch = 0; epoch < 300; epoch++)
    for (const { x, label, i } of set)
      if (i < 16) {
        const gradient = label / (1 + Math.exp(label * predict(x)))
        x.forEach((v, j) => (w[j] += 0.06 * (v * gradient - 0.01 * w[j])))
      }
  const score = (part) => [
    part.filter(({ x, label }) => Math.sign(predict(x)) === label).length,
    part.length,
  ]
  const report = {
    labels: votes ? 'votes' : 'pixel metric',
    weights: w,
    train: score(set.filter((s) => s.i < 16)),
    test: score(set.filter((s) => s.i >= 16)),
  }
  console.log(report)
  await writeFile('artifacts/light-ranker.json', JSON.stringify(report, null, 2))
  await writeFile(
    'artifacts/light-study.html',
    `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Forma · Сравнение света</title>
 <style>body{background:#f5f5f7;color:#1d1d1f;font:16px system-ui;text-align:center;padding:3vw}h1{letter-spacing:-.04em}button{border:none;background:white;color:#06c;font:inherit;border-radius:22px;cursor:pointer;margin:8px;padding:12px 20px}button:hover{outline:2px solid #06c}img{display:block;width:100%;border-radius:14px;margin-bottom:12px}main{display:grid;grid-template-columns:1fr 1fr;max-width:1410px;margin:auto}main button{padding:10px}@media(max-width:800px){main{grid-template-columns:1fr}}</style>
 <h1>Где мебель выглядит естественнее?</h1><p></p><main></main><button id="tie">Одинаково</button>
 <script>const rows=${JSON.stringify(rows.map((pair) => pair.map((v) => v.image)))},votes=[],main=document.querySelector('main'),tie=document.querySelector('#tie')
 function next(){const i=votes.length;main.replaceChildren()
 document.querySelector('p').textContent=i===rows.length?'Спасибо! Оценки можно сохранить локально.':'Комната '+(i+1)+' из '+rows.length
 if(i===rows.length){tie.textContent='Сохранить оценки';tie.onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(votes)]));a.download='votes.json';a.click()};return}
 const j=Math.random()<.5?1:0;[j,1-j].forEach((v,k)=>{const b=document.createElement('button');const img=new Image();img.src=rows[i][v];b.append(img,k?'Вариант Б':'Вариант А');b.onclick=()=>{votes.push(v?1:-1);next()};main.append(b)})}
 tie.onclick=()=>{votes.push(0);next()};next()</script></html>`,
  )
} finally {
  await browser.close()
  await server.close()
}
