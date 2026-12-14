import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { at, edge, axisRect, extent as bounds } from '../core/outline'
import { rad, type Opening, type Point, type Room, type Item } from '../core/model'
export type View = '3d' | 'plan' | 'ortho'
export type Tool = 'pick' | 'move' | 'turn' | 'pan'
export class CameraRig {
  perspective = new T.PerspectiveCamera(51, 1, 16, 120000)
  ortho = new T.OrthographicCamera(-1, 1, 1, -1, 1, 120000)
  controls: OrbitControls
  view: View = '3d'
  width = 1
  height = 1
  get camera() {
    return this.view === '3d' ? this.perspective : this.ortho
  }
  constructor(canvas: HTMLCanvasElement, change: () => void) {
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.addEventListener('change', change)
    this.controls.minDistance = 280
    this.controls.maxDistance = 49500
    this.controls.minZoom = 0.12
    this.controls.maxZoom = 30
    this.controls.maxPolarAngle = Math.PI * 0.498
    this.controls.touches.TWO = T.TOUCH.DOLLY_PAN
    this.controls.zoomSpeed = 1.2
  }
  resize(w: number, h: number) {
    this.width = w
    this.height = h
    const aspect = w / h
    this.perspective.aspect = aspect
    this.perspective.fov = T.MathUtils.radToDeg(
      2 * Math.atan(0.466 / Math.max(0.61, Math.min(1, aspect))),
    )
    this.perspective.updateProjectionMatrix()
    Object.assign(this.ortho, {
      left: -3000 * Math.max(1, aspect),
      right: 3000 * Math.max(1, aspect),
      top: 3000 / Math.min(1, aspect),
      bottom: -3000 / Math.min(1, aspect),
    })
    this.ortho.updateProjectionMatrix()
  }
  tool(tool: Tool) {
    const pan = tool === 'pan' || this.view === 'plan'
    this.controls.mouseButtons.LEFT = pan ? T.MOUSE.PAN : T.MOUSE.ROTATE
    this.controls.touches.ONE = pan ? T.TOUCH.PAN : T.TOUCH.ROTATE
  }
  switch(view: View) {
    this.view = view
    this.controls.object = this.camera
    this.controls.enableRotate = view !== 'plan'
  }
  home(room: Room, demo = false) {
    const { w, d, h } = room,
      extent = Math.max(w, d)
    const plan = this.view === 'plan'
    this.controls.target.set(0, plan ? 0 : h * 0.25, 0)
    if (demo && axisRect(room) && this.view === '3d') {
      const portrait = this.width < 700 && this.height > this.width
      const eye = h * (portrait ? 0.51 : 0.633)
      this.perspective.position.set(
        0,
        eye,
        Math.max(d * (portrait ? 0.68 : 0.76), w * (portrait ? 1.38 : 1.48) - d / 2),
      )
      this.controls.target.set(0, eye, -d * 0.42)
    } else if (plan) this.ortho.position.set(0, 35000, 0.01)
    else this.camera.position.set(extent * 0.65, h + extent * 0.84, extent * 1.25)
    const center = bounds(room.vertices)
    this.camera.position.x += center.x
    this.camera.position.z += center.z
    this.controls.target.x += center.x
    this.controls.target.z += center.z
    this.ortho.zoom = plan ? 4250 / extent : 4100 / Math.max(h, extent)
    if (plan) this.fitDoorArcs(room)
    this.camera.updateProjectionMatrix()
    this.controls.update()
  }
  fitDoorArcs(r: Room) {
    const cam = this.ortho
    for (const o of r.openings) {
      if (o.type !== 'door' || o.swing !== 'out') continue
      const e = edge(r, o.wall)!
      for (const t of [o.offset, o.offset + o.w]) {
        const end = at(e, t, -o.w)
        cam.zoom = Math.min(
          cam.zoom,
          (cam.right * 0.88) / Math.max(1, Math.abs(end.x - cam.position.x)),
          (cam.top * 0.78) / Math.max(1, Math.abs(end.z - cam.position.z)),
        )
      }
    }
    cam.updateProjectionMatrix()
  }
  focusDoor(r: Room, o: Opening) {
    const e = edge(r, o.wall)!,
      mid = o.offset + o.w / 2
    const target = at(e, mid),
      distance = Math.max(o.h * (this.height < 460 ? 1.95 : 1.64), o.w * 1.95)
    const p = at(e, mid, distance)
    this.controls.target.set(target.x, o.h * 0.47, target.z)
    this.camera.position.set(p.x, Math.min(o.h * 0.8, r.h - 120), p.z)
    this.controls.update()
  }
  frameSketch(points: Point[], force = false) {
    if (!points.length || this.view !== 'plan') return
    const box = bounds(points),
      cam = this.ortho
    const farX = Math.abs(box.x - cam.position.x) + box.w / 2
    const farZ = Math.abs(box.z - cam.position.z) + box.d / 2
    if (!force && farX < (cam.right * 0.88) / cam.zoom && farZ < (cam.top * 0.8) / cam.zoom) return
    this.controls.target.set(box.x, 0, box.z)
    cam.position.set(box.x, 35000, box.z + 0.01)
    cam.zoom = Math.min(
      force ? 3 : cam.zoom,
      (cam.right * 1.52) / Math.max(1, box.w),
      (cam.top * 1.36) / Math.max(1, box.d),
    )
    cam.updateProjectionMatrix()
    this.controls.update()
  }
  focus(o: Item) {
    const extent = Math.max(o.h, o.w, o.d)
    this.controls.target.set(o.x, o.y + o.h / 2, o.z)
    const a = rad(o.angle + 12)
    this.camera.position
      .copy(this.controls.target)
      .add(
        this.view === 'plan'
          ? new T.Vector3(0, 30000, 0.01)
          : new T.Vector3(Math.sin(a), 0.11, Math.cos(a)).multiplyScalar(
              extent * (this.height < 460 ? 1.99 : 1.57) + o.d / 2,
            ),
      )
    this.ortho.zoom = 3850 / extent
    this.camera.updateProjectionMatrix()
    this.controls.update()
  }
  snapshot() {
    return {
      p: this.camera.position.clone(),
      t: this.controls.target.clone(),
      zoom: this.camera.zoom,
      view: this.view,
    }
  }
  restore(saved: ReturnType<CameraRig['snapshot']>) {
    this.switch(saved.view)
    this.camera.position.copy(saved.p)
    this.camera.zoom = saved.zoom
    this.controls.target.copy(saved.t)
    this.camera.updateProjectionMatrix()
    this.controls.update()
  }
}
