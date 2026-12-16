import * as T from 'three'
import { CameraRig, type Tool } from './camera'
import { playCue } from '../core/sound'
import { pickPlan } from './plan'
import { addExact, adjustObstacle, showRoom, addPoint, cursor } from '../core/layout'
import { get, room, set, type Target } from '../core/store'
import {
  editRecess,
  recess,
  moveCorner,
  moveWall,
  offset,
  diff,
  dot,
  wrap,
  degrees,
  span,
  edge,
  along as projectAlong,
  depth,
} from '../core/outline'
import { clamp, type Opening, type Item } from '../core/model'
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
  let target: (Target & { input?: boolean }) | undefined
  const tolerance = () => (rig.ortho.right - rig.ortho.left) / (rig.ortho.zoom * canvas.clientWidth)
  function sketchPoint(e: PointerEvent, q: T.Vector3) {
    const s = get().sketch!
    return cursor(s, q, 10 * tolerance(), get().square && !e.altKey)
  }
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
    if (rig.view === 'plan' && anchor && !get().preview) {
      const pos = anchor,
        state = get(),
        px = tolerance()
      if (state.sketch) {
        press = { x: e.clientX, y: e.clientY, id: e.pointerId, anchor, drag: false, move: false }
        return
      }
      opening = r.openings.find((o) => {
        const e = edge(r, o.wall)!,
          t = projectAlong(e, pos)
        return Math.abs(depth(e, pos)) <= Math.max(65, px * 9) && t >= o.offset && t <= o.offset + o.w
      })
      const rect = canvas.getBoundingClientRect()
      const pick = pickPlan(r, pos, px, [e.clientX - rect.left, e.clientY - rect.top])
      if (pick && (state.panel === 'Комната' || pick.kind === 'obstacle' || pick.input)) {
        target = pick
        if (pick.input || (state.detail === 4 && pick.kind === 'corner')) opening = undefined
      }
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
      !!target ||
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
    if (get().sketch && rig.view === 'plan' && !press && e.pointerType !== 'touch') {
      const s = get().sketch!,
        p = point(e)
      if (p && !s.close && !s.length) {
        const hover = sketchPoint(e, p),
          last = s.points.at(-1)
        set({ sketch: { ...s, hover, angle: last ? wrap(degrees(diff(hover, last))) : s.angle } })
      }
      return
    }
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
        const edgeNow = edge(r, o.wall)!
        const offset = clamp(
          Math.round(o.offset + projectAlong(edgeNow, next) - projectAlong(edgeNow, anchor)),
          0,
          span(r, o.wall) - o.w,
        )
        room({ openings: r.openings.map((v) => (v.id === o.id ? { ...o, offset } : v)) })
      }
      return
    }
    if (target && anchor) {
      if (!press.drag) {
        press.drag = true
        api.start()
        set({ target, id: '' })
      }
      const pos = point(e),
        base = get().before!
      if (!pos || target.input || !base) return
      const r = base.room,
        wall = edge(r, target.id),
        delta = diff(pos, anchor)
      const grid = (v: number) => Math.round(v / (e.altKey ? 1 : 10)) * (e.altKey ? 1 : 10)
      const shift = { x: grid(delta.x), z: grid(delta.z) }
      if (target.kind === 'obstacle') {
        const a = r.obstacles.find((v) => v.id === target!.id)
        if (a) adjustObstacle(a, offset(a, shift, 1), base)
      } else if (wall) {
        if (target.kind === 'corner')
          room(moveCorner(r, wall, offset(wall.a, shift, 1), get().square && !e.altKey), base)
        else {
          const feature = recess(r, wall)
          if (feature && Math.abs(dot(delta, wall.u)) > Math.abs(dot(delta, wall.n))) {
            room(
              editRecess(
                r,
                feature,
                clamp(feature.offset + grid(dot(delta, wall.u)), 80, feature.full - feature.width - 80),
                feature.width,
                feature.depth,
              ),
              base,
            )
          } else room(moveWall(r, wall, grid(dot(delta, wall.n))), base)
        }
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
    target = undefined
  }
  function up(e: PointerEvent) {
    touches.delete(e.pointerId)
    const state = get()
    if (
      e.type === 'pointerup' &&
      press?.drag &&
      press.hit &&
      state.sound &&
      state.before &&
      state.p !== state.before &&
      !state.warning &&
      !opening &&
      !target
    ) {
      const from = press.hit
      const o = state.p.items.find((item) => item.id === from.id)
      if (o && Math.hypot(o.x - from.x, o.z - from.z) > 20) playCue('move')
    }
    const drawing = state.sketch
    if (press && e.type === 'pointerup') {
      if (drawing && rig.view === 'plan') {
        if (!press.drag && press.anchor && !drawing.close) {
          if (drawing.length) addExact()
          else addPoint(sketchPoint(e, press.anchor))
        }
      } else if (opening) {
        set({
          opening: opening.id,
          id: '',
          panel: 'Комната',
          target: undefined,
          detail: 1,
          sheet: true,
          level: 'work',
          compact: false,
          preview: undefined,
        })
      } else if (target) {
        showRoom(target.kind === 'obstacle' ? 5 : 4, target)
        if (target.input)
          requestAnimationFrame(() => {
            const input = document.querySelector<HTMLInputElement>(
              '.right input[aria-label="Длина стены"],.right input[aria-label="Ширина"]',
            )
            input?.focus()
            input?.select()
          })
      } else if (!press.drag) {
        if (!press.hit && get().panel === 'Комната') set({ target: undefined })
        else api.select(press.hit?.id ?? '', press.part)
      }
    }
    end()
  }
  function leave(e: PointerEvent) {
    const s = get().sketch
    if (s?.hover && e.pointerType !== 'touch' && !press) set({ sketch: { ...s, hover: undefined } })
  }
  const events = {
    pointerdown: down,
    pointermove: motion,
    pointerup: up,
    pointercancel: up,
    pointerleave: leave,
  }
  for (const [name, fn] of Object.entries(events))
    canvas.addEventListener(name, fn as EventListener, true)
  return () => {
    for (const [name, fn] of Object.entries(events))
      canvas.removeEventListener(name, fn as EventListener, true)
  }
}
