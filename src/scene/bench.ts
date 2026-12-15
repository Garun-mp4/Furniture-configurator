import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Models, type ModelView, orient } from './webModel'
import type { ModelMeta } from '../platform/schema'
import type { Finish } from '../core/model'

export function workbench(
  canvas: HTMLCanvasElement,
  url: string,
  initial: ModelMeta,
  onPick: (index: number) => void,
  status: (state: string) => void,
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false })
  renderer.setPixelRatio(Math.min(1.7, devicePixelRatio))
  renderer.setClearColor(0xf5f7fa)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(36, 1, 0.1, 100000)
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  const lamp = new T.DirectionalLight(0xfff7ea, 2.1)
  lamp.castShadow = true
  lamp.shadow.mapSize.set(1024, 1024)
  lamp.shadow.bias = -0.00015
  const rim = new T.DirectionalLight(0xe4eeff, 1.15)
  rim.position.set(1, 1, -1)
  const parent = new T.Group()
  const floor = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShadowMaterial({ opacity: 0.16 }))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  const front = new T.ArrowHelper(new T.Vector3(0, 0, 1), new T.Vector3(0, 0, 0), 1, 0x1265ba)
  const grid = new T.GridHelper(1, 40, 0x9cadbd, 0xd7e0e9)
  const wall = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshStandardMaterial({ color: 0xe9eff5, transparent: true, opacity: 0.48, depthWrite: false }),
  )
  wall.receiveShadow = true
  scene.add(
    parent,
    new T.HemisphereLight(0xffffff, 0xdfd7ca, 1.9),
    lamp,
    lamp.target,
    rim,
    floor,
    grid,
    wall,
    front,
  )
  const models = new Models({ site: { models: { asset: initial } }, media: () => url })
  let model: ModelView | undefined,
    dead = false,
    raf = 0,
    previous = '',
    fit = '',
    highlight = -1
  function draw() {
    raf = 0
    if (dead || !canvas.clientWidth || !canvas.clientHeight) return
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
    camera.aspect = canvas.clientWidth / canvas.clientHeight
    camera.updateProjectionMatrix()
    if (model) {
      for (const m of model.meshes) {
        const mat = m.material as T.MeshStandardMaterial
        mat.emissive.setHex(m.userData.slot === highlight ? 0x183f72 : 0)
      }
      status(model.state)
    }
    renderer.render(scene, camera)
  }
  function invalidate() {
    if (!dead && !raf) raf = requestAnimationFrame(draw)
  }
  function reset() {
    const direction = new T.Vector3(0.58, 0.42, 1).normalize()
    camera.position.copy(controls.target).addScaledVector(direction, controls.maxDistance / 3)
    controls.update()
    invalidate()
  }
  const pointer = new T.Vector2()
  function down(event: PointerEvent) {
    pointer.set(event.clientX, event.clientY)
  }
  function pick(event: PointerEvent) {
    if (!model || Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 4) return
    const box = canvas.getBoundingClientRect()
    const pos = new T.Vector2(
      ((event.clientX - box.left) * 2) / box.width - 1,
      1 - ((event.clientY - box.top) * 2) / box.height,
    )
    const ray = new T.Raycaster()
    ray.setFromCamera(pos, camera)
    const hit = ray.intersectObjects(model.meshes, false)[0]
    if (hit && hit.object.userData.slot >= 0) onPick(hit.object.userData.slot)
  }
  const lost = () => status('error')
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointerup', pick)
  canvas.addEventListener('webglcontextlost', lost)
  const observer = new ResizeObserver(invalidate)
  observer.observe(canvas)
  controls.addEventListener('change', invalidate)
  return {
    update(meta: ModelMeta, slots: Record<string, Finish>, selected: number) {
      const [w, h, d] = meta.size
      const next = JSON.stringify(slots)
      highlight = selected
      if (!model || next !== previous) {
        model?.dispose()
        previous = next
        model = models.show({ w, h, d, asset: 'asset', id: 'preview', slots }, parent, false, invalidate)
      }
      orient(model.group, meta)
      const key = [w, h, d, meta.height].join()
      if (fit !== key) {
        fit = key
        parent.position.y = meta.height
        const reach = Math.max(w, d, h + meta.height, 1),
          unit = Math.max(100, Math.ceil(reach / 1300) * 100)
        floor.scale.setScalar(reach * 4)
        grid.scale.setScalar(40 * unit)
        front.position.set(0, 0.01 * reach, d / 2 + 0.055 * reach)
        front.setLength(0.22 * reach, 0.062 * reach, 0.05 * reach)
        wall.visible = meta.wall
        wall.scale.setScalar(3 * reach)
        wall.position.set(0, reach, -d / 2 - 2)
        controls.target.set(0, (h + meta.height) / 2, 0)
        camera.near = reach * 0.002
        camera.far = reach * 30
        controls.minDistance = reach * 0.45
        controls.maxDistance = reach * 8.6
        lamp.position.set(-reach * 2, reach * 3, reach * 2)
        Object.assign(lamp.shadow.camera, {
          left: -reach,
          right: reach,
          bottom: -reach,
          top: reach,
          near: reach,
          far: reach * 7,
        })
        lamp.shadow.camera.updateProjectionMatrix()
        lamp.shadow.normalBias = reach * 0.0016
        reset()
      }
      invalidate()
    },
    reset,
    spin(direction: number) {
      const v = camera.position
        .clone()
        .sub(controls.target)
        .applyAxisAngle(new T.Vector3(0, 1, 0), direction * 0.4)
      camera.position.copy(controls.target).add(v)
      controls.update()
    },
    dispose() {
      dead = true
      cancelAnimationFrame(raf)
      observer.disconnect()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointerup', pick)
      canvas.removeEventListener('webglcontextlost', lost)
      controls.dispose()
      model?.dispose()
      grid.dispose()
      front.dispose()
      lamp.shadow.dispose()
      for (const m of [floor, wall]) {
        m.geometry.dispose()
        m.material.dispose()
      }
      renderer.dispose()
    },
  }
}
