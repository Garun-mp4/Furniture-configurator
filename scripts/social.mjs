import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

// Standalone layouts for link previews. Only the resulting JPEGs are deployed.
await mkdir('public/share', { recursive: true })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.goto(pathToFileURL('index.html').href)
  for (const editor of [false, true]) {
    const photo = editor ? 'scripts/hero/inside.webp' : 'public/interiors/forma-walnut.webp'
    await page.setContent(`<!doctype html>
      <html lang="ru">
      <link rel="stylesheet" href="node_modules/@fontsource-variable/inter/index.css">
      <style>
        body {
          margin: 0;
          height: 100vh;
          display: grid;
          align-content: center;
          justify-items: center;
          width: 490px;
          color: white;
          font: 520 40px/1.1 'Inter Variable', sans-serif;
          letter-spacing: -.045em;
        }
        .room { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: -1 }
        .brand { display: flex; align-items: center; gap: 20px; font-size: 104px; font-weight: 700; letter-spacing: -.065em }
        p { margin: 20px 0 0; color: #f5f5f7 }
        .samples { display: flex; gap: 24px; margin-top: 40px }
        i { width: 48px; height: 48px; border-radius: 50%; box-shadow: inset 0 0 0 1px #ffffff50 }
        i:nth-child(1) { background: url('public/interiors/forma-walnut.webp') 47% 20% / 2100%; outline: 3px solid white; outline-offset: 4px }
        i:nth-child(2) { background: url('public/interiors/forma-ash.webp') 47% 20% / 2100% }
        i:nth-child(3) { background: #d7c6b1 }
        i:nth-child(4) { background: #454443 }
      </style>
      <img class="room" src="${photo}" alt="">
      <div class="brand"><img src="public/mark-light.svg" width="100" alt="">Forma</div>
      <p>${editor ? '3D-конфигуратор' : 'Мебель на заказ'}</p>
      ${editor ? '<div class="samples"><i></i><i></i><i></i><i></i></div>' : ''}
      </html>`)
    await page.evaluate(async () => {
      await Promise.all([...document.images].map((image) => image.decode()))
      await document.fonts.ready
    })
    await page.screenshot({
      path: `public/share/${editor ? 'configurator' : 'forma'}.jpg`,
      quality: 92,
    })
  }
} finally {
  await browser.close()
}
