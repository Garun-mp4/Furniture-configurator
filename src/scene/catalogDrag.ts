import * as T from 'three'
import { commerce, createItem, productKey, hasProduct } from '../core/commerce'
import { droppedAt, placementIssue } from '../core/catalogPlacement'
import type { Item, Point } from '../core/model'
import { edges, along, depth, dot, inside } from '../core/outline'
import { get, placeItem, note } from '../core/store'
import type { CameraRig } from './camera'
import { Furniture, type Library } from './furniture'

type Drag = {
  button: HTMLElement
  pointer: number
  x: number
  y: number
  model?: Furniture
  original: Item
  hidden?: Furniture
}
export function catalogDrag(
  canvas: HTMLCanvasElement,
  rig: CameraRig,
  scene: T.Scene,
  lib: Library,
  invalidate: () => void,
  models: () => Map<string, Furniture>,
) {
  let drag: Drag | undefined
  let current: { item: Item; issue: string } | undefined
  const materials = new Map<T.Material, T.MeshPhongMaterial>()
  const ray = new T.Raycaster()
  const status = document.createElement('div')
  status.setAttribute('role', 'status')
  function down(e: PointerEvent) {
    const button = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-catalog]') : null
    const sku = button?.dataset.catalog
    if (
      !button ||
      !sku ||
      !hasProduct(sku) ||
      commerce?.store.site.limited ||
      drag ||
      !e.isPrimary ||
      e.button !== 0 ||
      get().guide ||
      get().mobile
    )
      return
    const preview = get().preview
    drag = {
      button,
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      original: preview && productKey(preview) === sku ? preview : createItem(sku),
    }
  }
  function blockClick(e: MouseEvent) {
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  function start(d: Drag) {
    d.button.setPointerCapture(d.pointer)
    d.button.closest('.card')?.classList.add('dragging')
    d.hidden = get().preview ? models().get(get().id) : undefined
    if (d.hidden) d.hidden.root.visible = false
    const m = (d.model = new Furniture(lib))
    m.update(d.original, true, false)
    for (const { mesh } of m.pieces) {
      const base = mesh.material as T.MeshStandardMaterial
      if (!materials.has(base))
        materials.set(
          base,
          new T.MeshPhongMaterial({
            color: base.color,
            map: base.map,
            transparent: true,
            opacity: 0.57,
            shininess: 12,
          }),
        )
      mesh.material = materials.get(base)!
      mesh.castShadow = false
    }
    scene.add(m.root)
    canvas.parentElement!.append(status)
    d.button.addEventListener('click', blockClick, true)
  }
  function destination(pointer: T.Vector2): Point | null {
    ray.setFromCamera(pointer, rig.camera)
    const r = get().p.room
    const floor = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), new T.Vector3())
    if (rig.view === 'plan' || (floor && inside(floor, r))) return floor
    // At eye level the pointer can hit the far wall before it hits the floor.
    const { origin, direction } = ray.ray
    let best = Infinity,
      wall: Point | null = null
    for (const e of edges(r)) {
      const v = dot(direction, e.n)
      if (v >= -1e-6) continue
      const t = -depth(e, origin) / v
      if (t < 0 || t >= best) continue
      const hit = ray.ray.at(t, new T.Vector3())
      if (hit.y < 0 || hit.y > r.h || along(e, hit) < 0 || along(e, hit) > e.length) continue
      best = t
      wall = hit
    }
    return wall
  }
  function motion(e: PointerEvent) {
    const d = drag
    if (!d || d.pointer !== e.pointerId) return
    if (!d.model) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return
      start(d)
    }
    const model = d.model!
    const b = canvas.getBoundingClientRect()
    const pointer = new T.Vector2(
      ((e.clientX - b.left) * 2) / b.width - 1,
      1 - ((e.clientY - b.top) * 2) / b.height,
    )
    const pos = Math.max(Math.abs(pointer.x), Math.abs(pointer.y)) <= 1 ? destination(pointer) : null
    model.root.visible = !!pos
    if (pos) {
      const p = get().p
      const item = droppedAt(d.original, pos, p, get().magnet && !e.altKey)
      const issue = placementIssue(item, p)
      current = { item, issue }
      model.update(item, true, false)
      for (const m of materials.values()) m.emissive.setHex(issue ? 0x832015 : 0x062765)
      status.className = 'drag-status' + (issue ? ' invalid' : '')
      const label = issue || 'Отпустите, чтобы поставить · Esc — отмена'
      if (status.textContent !== label) status.textContent = label
    } else {
      current = undefined
      status.className = 'drag-status'
      status.textContent = 'Перетащите модель на пол или к стене'
    }
    invalidate()
  }
  function clear() {
    const d = drag
    drag = undefined
    current = undefined
    if (!d?.model) return
    if (d.hidden) d.hidden.root.visible = true
    d.model.dispose()
    materials.forEach((m) => m.dispose())
    materials.clear()
    d.button.closest('.card')?.classList.remove('dragging')
    status.remove()
    if (d.button.hasPointerCapture(d.pointer)) d.button.releasePointerCapture(d.pointer)
    setTimeout(() => d.button.removeEventListener('click', blockClick, true), 0)
    invalidate()
  }
  function end(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return
    if (e.type === 'pointerup' && drag.model) {
      motion(e)
      const value = current
      clear()
      if (value?.issue) note(value.issue)
      else if (value) placeItem(value.item, 'drag')
    } else clear()
  }
  function key(e: KeyboardEvent) {
    if (!drag?.model) return
    e.stopImmediatePropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      clear()
    }
  }
  const events = {
    pointerdown: down,
    pointermove: motion,
    pointerup: end,
    pointercancel: end,
    lostpointercapture: end,
    keydown: key,
    blur: clear,
  }
  for (const [name, fn] of Object.entries(events))
    window.addEventListener(name, fn as EventListener, name !== 'blur')
  return {
    active: () => !!drag?.model,
    current: () => current,
    dispose() {
      clear()
      for (const [name, fn] of Object.entries(events))
        window.removeEventListener(name, fn as EventListener, name !== 'blur')
    },
  }
}
