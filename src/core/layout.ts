import { uid, type Lamp, type Point, type Room, type Obstacle, type Opening } from './model'
import { action, commit, get, note, room, set, view, type Target, type Sketch } from './store'
import { findPlace, invalidRoom, overlaps, problem, validOpening } from './placement'
import { previewWall, sketchPreview } from './sketch'
import {
  area,
  edges,
  offset,
  diff,
  degrees,
  dist,
  extent,
  reshape,
  reattach,
  transform,
  planMapping,
  preset,
  wrap,
  direction,
  vertex,
  invalidOutline,
} from './outline'

export function showRoom(detail: number, target?: Target) {
  const s = get()
  set({
    detail,
    target,
    id: '',
    panel: 'Комната',
    preview: undefined,
    sheet: true,
    level: 'work',
    compact: false,
    tool: 'pick',
    dims: true,
    opening: detail === 1 ? s.p.room.openings[0]?.id || '' : '',
    sketch: undefined,
  })
  if (detail === 2) view('3d')
  else if (s.view !== 'plan' || s.edit) view('plan')
}
export function complete() {
  set({
    detail: 0,
    target: undefined,
    sketch: undefined,
    panel: get().mobile ? '' : 'Мебель',
    sheet: false,
    tool: 'pick',
    dims: false,
  })
  view('3d')
}
export function replaceShape(r: Room, sketch?: Sketch) {
  const p = get().p
  const error = invalidOutline(r)
  if (error) {
    note(error)
    return
  }
  // Keep the original project intact until the whole sketch is accepted as one undo step.
  const empty = sketch && !sketch.keepFurniture
  const base = empty ? { ...p, items: [] } : p
  const candidate = {
    ...r,
    rug: empty ? false : r.rug,
    obstacles: sketch?.skipObstacles ? [] : r.obstacles,
  }
  const attached = sketch?.skipOpenings ? { ...candidate, openings: [] } : reattach(p.room, candidate)
  if (!attached) {
    note(
      sketch
        ? 'Проёмы не помещаются. Отключите перенос окон и дверей и замкните контур ещё раз.'
        : 'Не получается разместить проёмы. Сначала измените их размеры.',
    )
    return
  }
  if (room(attached, base)) {
    set({ target: undefined, sketch: undefined, detail: 4, opening: '' })
    action('home')
    if (attached.openings.length)
      note(
        get().p.items.some((a, i) => a !== p.items[i])
          ? 'Мебель сдвинута. Проверьте положение предметов и проёмов.'
          : 'Проверьте положение окон и дверей на новом плане.',
      )
  }
}
export function applyPreset(name: string) {
  replaceShape(preset(get().p.room, name))
}
export function rotatePlan(mirror: boolean) {
  const { p } = get(),
    r = transform(p.room, mirror),
    map = planMapping(p.room, mirror)
  const items = p.items.map((o) => ({
    ...o,
    ...map(o),
    angle: wrap(mirror ? -o.angle : o.angle - 90),
  }))
  const next = { ...p, room: r, items }
  if (p.lighting) {
    // Spot angles follow the floor direction vector, unlike furniture yaw.
    const move = (lamp: Lamp) => ({
      ...lamp,
      ...map(lamp),
      angle: wrap(mirror ? 180 - lamp.angle : lamp.angle + 90),
    })
    const { lamps, manual } = p.lighting
    next.lighting = {
      ...p.lighting,
      lamps: lamps.map(move),
      manual: manual && { ...manual, lamps: manual.lamps.map(move) },
    }
    if (
      [...next.lighting.lamps, ...(next.lighting.manual?.lamps ?? [])].some(
        (l) => Math.max(Math.abs(l.x), Math.abs(l.z)) > 30000,
      )
    ) {
      note('Светильник выходит за границы рабочего поля. Проверьте освещение.')
      return
    }
  }
  const error = invalidRoom(r) || items.some((o) => problem(o, next))
  if (error) {
    note('Не удалось повернуть план. Проверьте расположение предметов.')
    return
  }
  commit(next)
  set({ target: undefined })
  action('home')
}
export function createOpening(type: Opening['type'], id?: string) {
  const r = get().p.room
  for (const e of edges(r)) {
    if (id && e.id !== id) continue
    const w = Math.min(880, Math.floor(e.length - 100))
    if (w < 350) continue
    for (let offset = 50; offset <= e.length - w; offset += 50) {
      const o: Opening = {
        type,
        wall: e.id,
        offset,
        id: uid(),
        w,
        sill: type === 'door' ? 0 : 700,
        h: type === 'door' ? 2050 : 1300,
      }
      if (validOpening(o, r) && room({ openings: [...r.openings, o] })) {
        showRoom(1)
        set({ opening: o.id })
        return
      }
    }
  }
  note('Нет места для проёма на стене.')
}
export function addObstacle(kind: Obstacle['kind']) {
  const p = get().p,
    r = p.room,
    c = extent(r.vertices)
  const [w, d, y, h] = {
    column: [400, 400, 0, r.h],
    round: [400, 400, 0, r.h],
    duct: [500, 350, 0, r.h],
    pipe: [90, 90, 0, r.h],
    radiator: [850, 140, 130, 570],
    sill: [1100, 220, 780, 50],
    partition: [1600, 130, 0, r.h],
  }[kind]
  const obstacle: Obstacle = { id: uid(), kind, x: c.x, z: c.z, w, d, y, h, angle: 0 }
  const a = findPlace(obstacle, p)
  if (!a) {
    note('Нет места для препятствия. Освободите часть пола.')
    return
  }
  if (room({ obstacles: [...r.obstacles, a] })) set({ target: { kind: 'obstacle', id: a.id } })
}
export function adjustObstacle(a: Obstacle, patch: Partial<Obstacle>, base = get().p) {
  const v = { ...a, ...patch }
  if (a.kind === 'pipe' || a.kind === 'round') v.d = v.w
  if (base.items.some((o) => overlaps(o, v))) {
    note('Здесь стоит мебель. Переместите препятствие или мебель.')
    return
  }
  room({ obstacles: base.room.obstacles.map((t) => (t.id === a.id ? v : t)) }, base)
}

export function startSketch() {
  showRoom(3)
  set({ sketch: { points: [], angle: 0, length: '' } })
  action('home')
}
function nextAngle(points: Point[]) {
  return points.length < 2 ? 0 : wrap(degrees(diff(points.at(-1)!, points.at(-2)!)) + 90)
}
export function undoPoint() {
  const s = get().sketch
  if (!s) return
  const points = s.points.slice(0, -1)
  set({ sketch: { ...s, points, angle: nextAngle(points), length: '', hover: undefined, close: false } })
}
export function cursor(s: Sketch, p: Point, tol: number, magnet: boolean) {
  const { points } = s,
    last = points.at(-1)
  if (points.length >= 3 && dist(points[0], p) < tol * 1.6) return points[0]
  if (!magnet) return { x: Math.round(p.x), z: Math.round(p.z) }
  const grid = (v: number) => Math.round(v / 10) * 10
  let x = grid(p.x),
    z = grid(p.z)
  if (last) {
    const a = degrees(diff(p, last)),
      near = Math.round(a / 45) * 45
    if (Math.abs(a - near) < 4) {
      const q = offset(last, direction(near), grid(dist(p, last)))
      x = grid(q.x)
      z = grid(q.z)
    }
    for (const old of points) {
      if (Math.abs(old.x - x) < tol * 0.6) x = old.x
      if (Math.abs(old.z - z) < tol * 0.6) z = old.z
    }
  }
  return { x, z }
}
export function addPoint(p: Point) {
  const s = get().sketch
  if (!s || s.close) return
  if (s.points.length) {
    const { issue, closing } = previewWall(s.points, p)
    if (issue) {
      // Touch has no hover event. Keep the rejected wall visible until the next attempt.
      set({ sketch: { ...s, hover: p } })
      return
    }
    if (closing) return finishSketch()
  }
  const points = [...s.points, p]
  set({ sketch: { ...s, points, angle: nextAngle(points), length: '', hover: undefined } })
}
export function addExact() {
  const s = get().sketch
  if (!s) return
  const last = s.points.at(-1)
  if (!last) {
    addPoint(extent(get().p.room.vertices))
    return
  }
  if (!s.length) {
    note('Введите длину от 80 до 22 000 мм.')
    return
  }
  const { end, issue } = sketchPreview(s)
  if (end && !issue) addPoint(end)
}
export function finishSketch(correct = false) {
  const s = get().sketch
  if (!s || s.points.length < 3) return
  const { points, issue } = previewWall(s.points, s.points[0])
  if (issue) {
    set({ sketch: { ...s, hover: s.points[0], length: '' } })
    return
  }
  if (points.length < s.points.length && !correct) {
    set({ sketch: { ...s, close: true, hover: undefined, length: '' } })
    return
  }
  const pts = points.slice()
  if (area(pts) < 0) pts.reverse()
  const c = extent(pts),
    base = get().p.room,
    b = extent(base.vertices)
  replaceShape(
    reshape(
      base,
      pts.map((p) => vertex({ x: p.x - c.x + b.x, z: p.z - c.z + b.z })),
    ),
    s,
  )
}
export function sketchKey(e: KeyboardEvent) {
  const s = get().sketch
  if (!s) return false
  if ((e.ctrlKey || e.metaKey) && !['KeyZ', 'KeyS'].includes(e.code)) return false
  if (s.close && e.key === 'Enter') {
    finishSketch(true)
    e.preventDefault()
    return true
  }
  if (e.key === 'Escape') set({ sketch: undefined })
  else if (e.key === 'Backspace' && s.length) set({ sketch: { ...s, length: s.length.slice(0, -1) } })
  else if (e.key === 'Backspace' || ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ')) undoPoint()
  else if (e.key === 'Enter') {
    if (s.length) addExact()
    else if (s.hover) addPoint(s.hover)
    else finishSketch()
  } else if (/^\d$/.test(e.key) && s.points.length && !s.close)
    set({ sketch: { ...s, length: (s.length + e.key).slice(0, 5) } })
  else if (e.key.startsWith('Arrow'))
    set({
      sketch: {
        ...s,
        hover: undefined,
        angle: (
          { ArrowUp: 270, ArrowRight: 0, ArrowDown: 90, ArrowLeft: 180 } as Record<string, number>
        )[e.key],
      },
    })
  else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS')
    note('Замкните контур, чтобы сохранить проект.')
  else return false
  e.preventDefault()
  return true
}
