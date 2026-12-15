import * as T from 'three'
import { Furniture, Library } from '../scene/furniture'
import type { Store } from '../platform/shopContext'
import type { Item } from '../core/model'

// This renderer is loaded only as the visitor approaches the try-out section.
// It has no project store, camera loop or listeners in common with the editor.
export function mountPreview(
  canvas: HTMLCanvasElement,
  rule: HTMLElement,
  onReady: () => void,
  fit = false,
  store?: Store,
  onLoading?: () => void,
) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true })
  if (!context) throw Error('WebGL 2')
  const gl = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true })
  gl.setPixelRatio(Math.min(2, Math.max(1.5, devicePixelRatio)))
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 50, 16000)
  camera.position.set(0, 2000, 8500)
  camera.lookAt(0, 1220, 0)
  const library = new Library(store)
  const cabinet = new Furniture(library)
  const main = new T.DirectionalLight(0xfff3e8, 2.4)
  main.position.set(-3900, 4900, 3600)
  main.target.position.set(0, 1200, 0)
  main.castShadow = true
  main.shadow.mapSize.set(1024, 1024)
  Object.assign(main.shadow.camera, {
    left: -2400,
    right: 2400,
    top: 2500,
    bottom: -2500,
    near: 2000,
    far: 11500,
  })
  main.shadow.camera.updateProjectionMatrix()
  main.shadow.normalBias = 3
  main.shadow.bias = -0.0002
  main.shadow.radius = 3
  gl.shadowMap.enabled = true
  gl.shadowMap.type = T.PCFShadowMap
  const soft = new T.DirectionalLight(0xfff5dd, 1.35)
  const inside = new T.PointLight(0xffdaae, 0, 2900, 2)
  inside.position.set(0, 1910, 420)
  cabinet.root.add(inside)
  soft.position.set(3000, 3500, -3500)
  cabinet.shade.material.color.set(0x000000)
  cabinet.shade.material.opacity = 0.86
  scene.add(cabinet.root, main, main.target, soft, new T.HemisphereLight(0xfffbf8, 0xc0ad9c, 1.54))
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0,
    last = 0,
    dead = false,
    texture = false,
    visible = false,
    ready = false
  let yaw = -0.56,
    target = -0.32,
    opening = 0,
    progress = 0
  const point = new T.Vector3()
  function invalidate() {
    if (!frame && visible && texture && !dead && cabinet.item) frame = requestAnimationFrame(draw)
  }
  function draw(now: number) {
    frame = 0
    if (!visible || dead || (cabinet.model && cabinet.model.state !== 'ready')) return
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const dpr = gl.getPixelRatio()
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr))
      gl.setSize(w, h, false)
    yaw += (target - yaw) * (motion.matches ? 1 : 1 - Math.exp(-dt * 13))
    if (Math.abs(yaw - target) < 0.0008) yaw = target
    progress +=
      Math.sign(opening - progress) *
      Math.min(Math.abs(opening - progress), motion.matches ? 1 : dt * 1.65)
    const { w: width, h: height, d: depth } = cabinet.item
    cabinet.root.rotation.y = yaw
    if (fit) cabinet.shade.material.opacity = cabinet.item.asset ? 0.23 : 0.39
    cabinet.swing = progress * progress * (3 - 2 * progress)
    inside.intensity = cabinet.swing * 215000
    cabinet.place()
    // Fit the open door envelope as well as the carcass. Keep the same scale while resizing.
    if (fit) {
      camera.position.set(0, height / 2 + Math.min(3200, depth + 700), 8500)
      camera.lookAt(0, height / 2, 0)
    }
    const scale = fit
      ? Math.min(w / (Math.hypot(width, depth) * 1.24), h / (height * 1.22 + depth * 0.45 + 170))
      : Math.min(w / 3730, h / 3060)
    camera.left = -w / scale / 2
    camera.right = -camera.left
    camera.top = h / scale / 2 + 85
    camera.bottom = -h / scale / 2 + 85
    camera.updateProjectionMatrix()
    gl.render(scene, camera)
    function screen(x: number) {
      point
        .set(x, height + 236, depth / 2)
        .applyMatrix4(cabinet.root.matrixWorld)
        .project(camera)
      return { x: ((1 + point.x) * w) / 2, y: ((1 - point.y) * h) / 2 }
    }
    const a = screen(-width / 2),
      b = screen(width / 2)
    rule.style.width = Math.hypot(b.x - a.x, b.y - a.y) + 'px'
    rule.style.transform =
      'translate(' + a.x + 'px,' + a.y + 'px) rotate(' + Math.atan2(b.y - a.y, b.x - a.x) + 'rad)'
    if (!ready) {
      ready = true
      onReady()
    }
    if (progress !== opening || yaw !== target) invalidate()
  }
  library.onload = () => {
    texture = true
    invalidate()
  }
  const size = new ResizeObserver(invalidate)
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    invalidate()
  })
  size.observe(canvas)
  observer.observe(canvas)
  return {
    update(item: Item, open: boolean) {
      if (cabinet.item !== item) cabinet.update(item, false, false)
      if (cabinet.model?.state === 'loading' && ready) {
        ready = false
        onLoading?.()
      }
      opening = open ? 1 : 0
      invalidate()
    },
    rotate(dx: number) {
      target = fit ? target + dx : T.MathUtils.clamp(target + dx, -1.05, 1.05)
      invalidate()
    },
    turn() {
      target = target < -0.08 ? 0.4 : target > 0.08 ? 0 : -0.4
      invalidate()
    },
    dispose() {
      dead = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      size.disconnect()
      cabinet.dispose()
      library.dispose()
      main.shadow.dispose()
      gl.dispose()
    },
  }
}
