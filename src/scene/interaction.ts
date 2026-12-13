import * as T from 'three'
import { CameraRig, type Tool } from './camera'
import { get, room, set } from '../core/store'
import { clamp, span, type Opening, type Item } from '../core/model'
export function interaction(
  canvas: HTMLCanvasElement,
  rig: CameraRig,
  api: {
    tool: () => Tool
    meshes: () => T.Object3D[]
    item: (id: string) => Item | undefined
    select: (id: string, part?: number) => void
    start: () => void
    end: () => void
    drag: (o: Item, snap: boolean) => void
  },
) {
  const pointer = new T.Vector2(),
    ray = new T.Raycaster(),
    floor = new T.Plane(new T.Vector3(0, 1, 0), 0)
  function point(e: PointerEvent) {
    const b = canvas.getBoundingClientRect()
    pointer.set((2 * (e.clientX - b.left)) / b.width - 1, 1 - (2 * (e.clientY - b.top)) / b.height)
    ray.setFromCamera(pointer, rig.camera)
    return ray.ray.intersectPlane(floor, new T.Vector3())
  }
  let opening: Opening | undefined
  const along = (o: Opening, p: T.Vector3) =>
    o.wall === 'left' ? -p.z : o.wall === 'right' ? p.z : o.wall === 'back' ? p.x : -p.x
  let press:
    | {
        x: number
        y: number
        id: number
        hit?: Item
        part?: number
        anchor: T.Vector3 | null
        drag: boolean
        move: boolean
      }
    | undefined
  const touches = new Set<number>()
  function down(e: PointerEvent) {
    touches.add(e.pointerId)
    if (touches.size > 1) {
      end()
      return
    }
    if (e.button !== 0 || api.tool() === 'pan') return
    floor.constant = 0
    let anchor = point(e)
    const r = get().p.room
    if (rig.view === 'plan' && anchor) {
      const pos = anchor
      opening = r.openings.find((o) => {
        const distance = {
          left: r.w / 2 + pos.x,
          right: r.w / 2 - pos.x,
          back: r.d / 2 + pos.z,
          front: r.d / 2 - pos.z,
        }[o.wall]
        const t = along(o, pos) + span(r, o.wall) / 2
        return Math.abs(distance) < 105 && t >= o.offset && t <= o.offset + o.w
      })
    }
    const hit = ray.intersectObjects(api.meshes(), true).find((h) => h.object.userData.id)
    const item = hit && api.item(hit.object.userData.id)
    let part = hit?.object.userData.section
    if (hit && item && hit.object.parent) {
      const x = hit.object.parent.worldToLocal(hit.point.clone()).x
      let left = -item.w / 2 + item.t
      const index = item.sections.findIndex((s) => {
        left += s.width + item.t
        return x <= left
      })
      if (index >= 0) part = index
      if (!opening && rig.view !== 'plan') {
        floor.constant = -Math.min(hit.point.y, rig.camera.position.y - 500)
        anchor = point(e)
      }
    }
    const move =
      !!opening ||
      (!!item && (e.pointerType !== 'touch' || api.tool() !== 'pick' || rig.view === 'plan'))
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, anchor, hit: item, part, drag: false, move }
    if (move) {
      rig.controls.enableRotate = false
      rig.controls.enablePan = false
      canvas.setPointerCapture(e.pointerId)
    }
  }
  function motion(e: PointerEvent) {
    if (!press || e.pointerId !== press.id) return
    const { x, y, hit, anchor, move } = press
    if (!press.drag && Math.hypot(x - e.clientX, y - e.clientY) < 5) return
    if (opening && anchor) {
      if (!press.drag) {
        press.drag = true
        api.start()
      }
      const next = point(e),
        r = get().p.room,
        o = opening
      if (next) {
        const offset = clamp(
          Math.round(o.offset + along(o, next) - along(o, anchor)),
          0,
          span(r, o.wall) - o.w,
        )
        room({ openings: r.openings.map((v) => (v.id === o.id ? { ...o, offset } : v)) })
      }
      return
    }
    if (!hit || !move) {
      end()
      return
    }
    if (!press.drag) {
      press.drag = true
      api.select(hit.id)
      api.start()
    }
    if (api.tool() === 'turn')
      api.drag({ ...hit, angle: Math.round(hit.angle + (e.clientX - x) * 0.65) }, false)
    else {
      const next = point(e)
      if (anchor && next)
        api.drag(
          { ...hit, x: Math.round(hit.x + next.x - anchor.x), z: Math.round(hit.z + next.z - anchor.z) },
          !e.altKey,
        )
    }
  }
  function end() {
    if (press?.drag) api.end()
    rig.controls.enableRotate = rig.view !== 'plan'
    rig.controls.enablePan = true
    press = undefined
    opening = undefined
  }
  function up(e: PointerEvent) {
    touches.delete(e.pointerId)
    if (opening)
      set({
        opening: opening.id,
        id: '',
        panel: 'Комната',
        detail: 1,
        sheet: true,
        compact: false,
        preview: '',
      })
    else if (press && !press.drag && e.type === 'pointerup') api.select(press.hit?.id ?? '', press.part)
    end()
  }
  const events = { pointerdown: down, pointermove: motion, pointerup: up, pointercancel: up }
  for (const [name, fn] of Object.entries(events))
    canvas.addEventListener(name, fn as EventListener, true)
  return () => {
    for (const [name, fn] of Object.entries(events))
      canvas.removeEventListener(name, fn as EventListener, true)
  }
}
