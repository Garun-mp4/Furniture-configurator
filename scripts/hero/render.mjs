import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
const directory = 'artifacts/film'
mkdirSync(directory, { recursive: true })
const files = new Map([
  [
    '/',
    Buffer.from(
      '<!doctype html><link rel=icon href="data:,"><style>*{margin:0}</style><script type=module src="/studio.js"></script>',
    ),
  ],
  ['/studio.js', readFileSync('scripts/hero/studio.js')],
  ['/inside.webp', readFileSync('scripts/hero/inside.webp')],
])
for (const id of ['walnut', 'ash', 'sand', 'graphite'])
  files.set('/' + id + '.webp', readFileSync('public/interiors/forma-' + id + '.webp'))
for (const id of ['three.module.js', 'three.core.js'])
  files.set('/' + id, readFileSync('node_modules/three/build/' + id))
const server = createServer((req, res) => {
  if (!files.has(req.url)) {
    res.writeHead(404)
    res.end()
    return
  }
  res.writeHead(200, {
    'content-type': req.url.endsWith('js')
      ? 'application/javascript'
      : req.url.endsWith('webp')
        ? 'image/webp'
        : 'text/html',
  })
  res.end(files.get(req.url))
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const b = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
try {
  const page = await b.newPage({ viewport: { width: 1776, height: 888 } })
  page.on('pageerror', (err) => console.error(err))
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text())
  })
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.waitForFunction(() => window.frame)
  const capture = async (t) => Buffer.from(await page.evaluate((t) => window.frame(t), t), 'base64')
  if (process.argv.length > 2) {
    for (const t of process.argv.slice(2))
      writeFileSync(directory + '/t' + t + '.jpg', await capture(+t))
  } else {
    const encoder = spawn(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-f',
        'image2pipe',
        '-vcodec',
        'mjpeg',
        '-r',
        '60',
        '-i',
        'pipe:0',
        '-frames:v',
        '780',
        '-an',
        '-vcodec',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-preset',
        'medium',
        '-crf',
        '16',
        '-movflags',
        '+faststart',
        directory + '/showroom.mp4',
      ],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    )
    const done = once(encoder, 'exit')
    for (let i = 0; i < 780; i++) {
      const image = await capture(i / 60)
      if (i % 60 === 0) console.log('Frame ' + i)
      if (!encoder.stdin.write(image)) await once(encoder.stdin, 'drain')
    }
    encoder.stdin.end()
    if ((await done)[0] !== 0) throw Error('FFmpeg')
  }
} finally {
  await b.close()
  server.close()
}
