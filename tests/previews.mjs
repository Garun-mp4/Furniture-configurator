import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto(process.env.URL || 'http://127.0.0.1:5173/configurator/')
  const images = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js')
    const { catalog, make } = await import('/src/core/catalog.ts')
    const { Library, Furniture } = await import('/src/scene/furniture.ts')
    const gl = new T.WebGLRenderer({ antialias: true, alpha: true })
    gl.setSize(300, 300)
    const scene = new T.Scene(),
      camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 30000)
    const light = new T.DirectionalLight('#fff8f1', 2.24)
    light.position.set(-4, 6, 5)
    scene.add(light, new T.HemisphereLight('#fff', '#edd5bf', 1.72))
    const lib = new Library()
    await new Promise((resolve) => (lib.onload = resolve))
    const images = {}
    for (const key of Object.keys(catalog)) {
      const o = make(key)
      const obj = new Furniture(lib)
      obj.update({ ...o, y: 0 }, false, false)
      scene.add(obj.root)
      obj.shade.visible = false
      const size = Math.max(o.h + o.d * 0.23, o.w * 0.93 + o.d * 0.41) * 0.58
      camera.zoom = 1 / size
      camera.updateProjectionMatrix()
      camera.position.set(-3800, o.h / 2 + 1900, 8800)
      camera.lookAt(0, o.h / 2, 0)
      gl.render(scene, camera)
      images[key] = gl.domElement.toDataURL('image/webp', 0.94).split(',')[1]
      obj.dispose()
    }
    lib.dispose()
    gl.dispose()
    return images
  })
  await mkdir('public/models', { recursive: true })
  for (const [key, value] of Object.entries(images))
    await writeFile('public/models/' + key + '.webp', Buffer.from(value, 'base64'))
  console.log(Object.keys(images).length, 'превью')
} finally {
  await browser.close()
}
