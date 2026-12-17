import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

// Standalone measurement, deliberately excluded from the customer bundle.
const server = await createServer({
  server: { port: 4253, host: '127.0.0.1', strictPort: true },
  optimizeDeps: { include: ['three-gpu-pathtracer'] },
})
await server.listen()
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
try {
  await mkdir('artifacts', { recursive: true })
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const errors = []
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(-800))
  })
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto('http://127.0.0.1:4253/configurator/')
  await p.getByRole('button', { name: 'Пропустить', exact: true }).click()
  await p.getByRole('button', { name: 'Свет', exact: true }).click()
  await p.getByRole('button', { name: 'Рекомендуемое', exact: true }).click()
  await p.waitForLoadState('networkidle')
  const result = await p.evaluate(async () => {
    const { openTour } = await import('/src/scene/presentation.ts')
    const { WebGLPathTracer, GradientEquirectTexture } = await import('/scripts/path-study-client.js')
    const stage = openTour()
    const { scene, gl, camera } = stage
    const c = document.createElement('canvas')
    c.width = 640
    c.height = 360
    stage.paint(c, 1)
    const results = [{ id: 'fast', url: c.toDataURL() }]
    // Three's PMREM cube is not an equirectangular map. Use the same
    // hemisphere colours for this independent convergence experiment.
    const sky = scene.children.find((o) => o.isHemisphereLight)
    const map = new GradientEquirectTexture(256)
    map.topColor.copy(sky.color)
    map.bottomColor.copy(sky.groundColor)
    map.update()
    scene.environment = map
    scene.environmentIntensity = 0.55
    scene.traverse((o) => {
      if (o.userData.shadowOnly || o.material?.transparent || o.material?.isMeshBasicMaterial)
        o.visible = false
    })
    const started = performance.now()
    const tracer = new WebGLPathTracer(gl)
    tracer.bounces = 3
    tracer.tiles.set(2, 2)
    tracer.textureSize.set(512, 512)
    tracer.renderDelay = 0
    tracer.fadeDuration = 0
    tracer.minSamples = 1
    tracer.setScene(scene, camera)
    for (const deadline of [1000, 3000, 5000, 15000, 120000]) {
      do {
        await new Promise((resolve) => requestAnimationFrame(resolve))
        tracer.renderSample()
        c.getContext('2d').drawImage(gl.domElement, 0, 0)
      } while (performance.now() - started < deadline && tracer.samples < 16)
      results.push({
        id: String(deadline),
        elapsed: Math.round(performance.now() - started),
        compiling: tracer.isCompiling,
        samples: tracer.samples,
        url: c.toDataURL(),
      })
    }
    tracer.dispose()
    map.dispose()
    return results
  })
  for (const { id, url, ...info } of result) {
    await writeFile('artifacts/path-' + id + '.png', Buffer.from(url.split(',')[1], 'base64'))
    console.log(id, info)
  }
  assert.deepEqual(errors, [])
  assert(result.at(-1).samples >= 1)
} finally {
  await browser.close()
  await server.close()
}
