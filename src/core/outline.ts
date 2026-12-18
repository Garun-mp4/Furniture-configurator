import { clamp, uid, type Room, type Point, type Vertex, type Opening, rad } from './model'
export const eps = 0.01
export const diff = (p: Point, q: Point) => ({ x: p.x - q.x, z: p.z - q.z })
export const dot = (a: Point, b: Point) => a.x * b.x + a.z * b.z
export const cross = (a: Point, b: Point) => a.x * b.z - a.z * b.x
export const offset = (p: Point, u: Point, t: number) => ({ x: p.x + t * u.x, z: p.z + t * u.z })
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
export const direction = (a: number) => ({ x: Math.cos(rad(a)), z: Math.sin(rad(a)) })
export const degrees = (p: Point) => (Math.atan2(p.z, p.x) * 180) / Math.PI
export const wrap = (v: number) => ((v % 360) + 360) % 360
export const next = <T>(a: T[], i: number) => a[(i + a.length) % a.length]
export function extent(v: Point[]) {
  const xs = v.map((p) => p.x),
    zs = v.map((p) => p.z)
  const left = Math.min(...xs),
    right = Math.max(...xs),
    back = Math.min(...zs),
    front = Math.max(...zs)
  return {
    left,
    right,
    front,
    back,
    w: right - left,
    d: front - back,
    x: (left + right) / 2,
    z: (back + front) / 2,
  }
}
export const area = (v: Point[]) => v.reduce((sum, p, i) => sum + cross(p, next(v, i + 1)), 0) / 2
export const sqm = (r: Room) =>
  (area(r.vertices) / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' м²'
export function segment(a: Point, b: Point) {
  const length = dist(a, b),
    u = offset({ x: 0, z: 0 }, diff(b, a), 1 / (length || 1))
  return { a, b, length, u, n: { x: -u.z, z: u.x } }
}
export type Segment = ReturnType<typeof segment>
export const along = (e: Segment, p: Point) => dot(diff(p, e.a), e.u)
export const depth = (e: Segment, p: Point) => dot(diff(p, e.a), e.n)
export const at = (e: Segment, t: number, h = 0) => offset(offset(e.a, e.u, t), e.n, h)
export const closest = (e: Segment, p: Point) => at(e, clamp(along(e, p), 0, e.length))
export const gap = (e: Segment, p: Point) => dist(closest(e, p), p)
function buildEdges(v: Vertex[]) {
  return v.map((a, i) => ({ ...segment(a, next(v, i + 1)), id: a.id, i, locked: !!a.locked }))
}
export type Edge = ReturnType<typeof buildEdges>[number]
const cache = new WeakMap<Vertex[], Edge[]>()
export function edges(r: Room) {
  if (!cache.has(r.vertices)) cache.set(r.vertices, buildEdges(r.vertices))
  return cache.get(r.vertices)!
}
export const edge = (r: Room, id: string) => edges(r).find((e) => e.id === id)
export const span = (r: Room, id: string) => edge(r, id)?.length ?? 0
export const perimeter = (r: Room) => edges(r).reduce((a, e) => a + e.length, 0)
export function axisRect(r: Room) {
  return r.vertices.length === 4 && edges(r).every((e) => Math.abs(e.u.x * e.u.z) < 1e-8)
}
export function inside(p: Point, r: Room) {
  let result = false
  for (const e of edges(r)) {
    if (gap(e, p) < eps) return true
    const { a, b } = e
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x)
      result = !result
  }
  return result
}
function intersect(a: Segment, b: Segment) {
  if (gap(a, b.a) < eps || gap(a, b.b) < eps || gap(b, a.a) < eps || gap(b, a.b) < eps) return true
  return depth(a, b.a) * depth(a, b.b) < 0 && depth(b, a.a) * depth(b, a.b) < 0
}
export type WallIssue = { message: string; walls: number[] }

// Check one wall against its predecessors. Only the closing wall shares a
// vertex with the first one, and even there doubling back is invalid.
export function wallIssue(list: Segment[], i: number, closing: boolean): WallIssue | undefined {
  const wall = list[i]
  if (wall.length < 80 - eps)
    return { message: `Стена ${i + 1} слишком короткая. Минимальная длина — 80 мм.`, walls: [i] }
  const walls = [i]
  let overlap = false
  for (let j = 0; j < i; j++) {
    if (j === i - 1 || (closing && j === 0)) {
      if (dot(wall.u, list[j].u) >= -0.995) continue
      overlap = true
    } else if (!intersect(wall, list[j])) continue
    walls.push(j)
  }
  if (walls.length === 1) return
  const message =
    walls.length > 2
      ? `Стена ${i + 1} задевает несколько стен.`
      : overlap
        ? `Стены ${walls[1] + 1} и ${i + 1} накладываются друг на друга.`
        : `Стена ${i + 1} пересекает стену ${walls[1] + 1}.`
  return { message, walls }
}
export function sizeIssue(v: Point[], closed: boolean) {
  const { w, d } = extent(v)
  if (Math.max(w, d) > 15000 + eps) return 'Ширина и глубина комнаты не могут превышать 15 м.'
  if (closed && Math.min(w, d) < 1500 - eps)
    return 'Ширина и глубина комнаты должны быть не меньше 1,5 м.'
  if (closed && Math.abs(area(v)) < 500000) return 'Площадь комнаты должна быть не меньше 0,5 м².'
  return ''
}
export function invalidOutline(r: Room) {
  const v = r.vertices,
    b = extent(v)
  if (v.length < 3 || v.length > 80 || new Set(v.map((p) => p.id)).size !== v.length)
    return 'Контур должен содержать от 3 до 80 разных углов.'
  if (v.some((p) => ![p.x, p.z].every((n) => Number.isFinite(n) && Math.abs(n) <= 30000)))
    return 'Точка вне рабочего поля.'
  if (Math.abs(b.w - r.w) > eps || Math.abs(b.d - r.d) > eps) return 'Габариты не совпадают с контуром.'
  const list = edges(r)
  for (const e of list) {
    const issue = wallIssue(list, e.i, e.i === list.length - 1)
    if (issue) return issue.message
  }
  return sizeIssue(v, true) || (area(v) < 0 ? 'Проверьте направление обхода стен.' : '')
}
export function reshape(r: Room, vertices: Vertex[]) {
  const { w, d } = extent(vertices)
  return { ...r, w, d, vertices }
}
export function scaleRoom(r: Room, w: number, d: number) {
  const c = extent(r.vertices)
  return reshape(
    r,
    r.vertices.map((p) => ({
      ...p,
      x: c.x + ((p.x - c.x) * w) / r.w,
      z: c.z + ((p.z - c.z) * d) / r.d,
    })),
  )
}
export function lockedError(r: Room, candidate: Room) {
  return edges(r).some((e) => e.locked && Math.abs(span(candidate, e.id) - e.length) > eps)
    ? 'Изменится закреплённая длина. Снимите замок со стены.'
    : ''
}
export function lock(r: Room, id: string) {
  return { ...r, vertices: r.vertices.map((p) => (p.id === id ? { ...p, locked: !p.locked } : p)) }
}
export function moveWall(r: Room, e: Edge, t: number) {
  const list = edges(r)
  // Intersect the parallel offset line with both neighbouring wall lines.
  const shift = (i: number, sign: number) => {
    const u = next(list, i + sign).u
    return Math.abs(dot(u, e.n)) < 1e-6
      ? offset({ x: 0, z: 0 }, e.n, t)
      : offset({ x: 0, z: 0 }, u, t / dot(u, e.n))
  }
  return reshape(
    r,
    r.vertices.map((p, i) => {
      if (i !== e.i && i !== (e.i + 1) % list.length) return p
      return { ...p, ...offset(p, shift(e.i, i === e.i ? -1 : 1), 1) }
    }),
  )
}
export function moveCorner(r: Room, e: Edge, q: Point, square = true) {
  const v = r.vertices.map((p) => ({ ...p })),
    p = v[e.i]
  if (square)
    for (const step of [-1, 1]) {
      const adj = next(v, e.i + step)
      if (Math.abs(p.x - adj.x) < eps) adj.x = q.x
      if (Math.abs(p.z - adj.z) < eps) adj.z = q.z
    }
  p.x = q.x
  p.z = q.z
  return reshape(r, v)
}
export function setLength(r: Room, e: Edge, length: number, square = true) {
  const f = next(edges(r), e.i + 1)
  if (square && Math.abs(dot(e.u, f.n)) > 0.01)
    return moveWall(r, f, (length - e.length) * dot(e.u, f.n))
  return moveCorner(r, f, at(e, length), false)
}
export function cornerAngle(r: Room, e: Edge) {
  return wrap(180 + degrees(next(edges(r), e.i - 1).u) - degrees(e.u))
}
export function setAngle(r: Room, e: Edge, angle: number) {
  const u = direction(degrees(next(edges(r), e.i - 1).u) + 180 - angle)
  return moveCorner(r, next(edges(r), e.i + 1), offset(e.a, u, e.length), false)
}
export const vertex = (p: Point): Vertex => ({ x: p.x, z: p.z, id: uid() })
export function divide(r: Room, e: Edge, t: number) {
  const v = [...r.vertices],
    p = vertex(at(e, t))
  v.splice(e.i + 1, 0, p)
  return {
    ...reshape(r, v),
    openings: r.openings.map((o) =>
      o.wall === e.id && o.offset >= t ? { ...o, wall: p.id, offset: o.offset - t } : o,
    ),
  }
}
export function bevel(r: Room, e: Edge, t: number) {
  const prev = next(edges(r), e.i - 1),
    v = [...r.vertices]
  v.splice(e.i, 1, vertex(at(prev, prev.length - t)), { ...v[e.i], ...at(e, t) })
  return {
    ...reshape(r, v),
    openings: r.openings.map((o) => (o.wall === e.id ? { ...o, offset: o.offset - t } : o)),
  }
}
export function removeCorner(r: Room, e: Edge) {
  const prev = next(edges(r), e.i - 1)
  return {
    ...reshape(
      r,
      r.vertices.filter((p) => p.id !== e.id),
    ),
    openings: r.openings.map((o) =>
      o.wall === e.id ? { ...o, wall: prev.id, offset: prev.length + o.offset } : o,
    ),
  }
}
export type Recess = { e: Edge; offset: number; width: number; depth: number; full: number }
export function recess(r: Room, e: Edge): Recess | undefined {
  const list = edges(r)
  if (list.length < 6) return
  const l = next(list, e.i - 1),
    a = next(list, e.i - 2),
    b = next(list, e.i + 2),
    rr = next(list, e.i + 1)
  if (
    dot(a.u, e.u) < 0.999999 ||
    dot(b.u, e.u) < 0.999999 ||
    Math.abs(dot(l.u, e.u)) > 1e-6 ||
    dot(l.u, rr.u) > -0.999999 ||
    Math.abs(l.length - rr.length) > eps
  )
    return
  return {
    e,
    offset: a.length,
    full: a.length + e.length + b.length,
    width: e.length,
    depth: dot(l.u, e.n) * l.length,
  }
}
export function insertRecess(r: Room, e: Edge, t: number, w: number, h: number) {
  const v = [...r.vertices]
  const pts = [at(e, t), at(e, t, h), at(e, t + w, h), at(e, t + w)].map(vertex)
  v.splice(e.i + 1, 0, ...pts)
  return {
    ...reshape(r, v),
    openings: r.openings.map((o) =>
      o.wall === e.id && o.offset >= t + w ? { ...o, wall: pts[3].id, offset: o.offset - t - w } : o,
    ),
  }
}
export function editRecess(r: Room, f: Recess, t: number, w: number, h: number) {
  const v = r.vertices.map((p) => ({ ...p })),
    i = f.e.i
  const base = segment(next(v, i - 2), next(v, i + 3))
  ;[at(base, t), at(base, t, h), at(base, t + w, h), at(base, t + w)].forEach((p, j) =>
    Object.assign(next(v, i + j - 1), p),
  )
  const shift = f.offset + f.width - t - w
  return {
    ...reshape(r, v),
    openings: r.openings.map((o) =>
      o.wall === next(v, i + 2).id ? { ...o, offset: o.offset + shift } : o,
    ),
  }
}
export function flatten(r: Room, f: Recess) {
  const list = edges(r),
    i = f.e.i
  const removed = [-1, 0, 1, 2].map((n) => next(list, i + n).id)
  const a = next(list, i - 2)
  const openings = r.openings.map((o) =>
    o.wall === removed[3] ? { ...o, wall: a.id, offset: o.offset + f.offset + f.width } : o,
  )
  return {
    ...reshape(
      r,
      r.vertices.filter((p) => !removed.includes(p.id)),
    ),
    openings,
  }
}
export const templates: Record<string, number[][]> = {
  Прямоугольная: [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],
  'Г-образная': [
    [0, 0],
    [0.6, 0],
    [0.6, 0.43],
    [1, 0.43],
    [1, 1],
    [0, 1],
  ],
  'П-образная': [
    [0, 0],
    [0.32, 0],
    [0.32, 0.52],
    [0.68, 0.52],
    [0.68, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],
  'Т-образная': [
    [0, 0],
    [1, 0],
    [1, 0.42],
    [0.73, 0.42],
    [0.73, 1],
    [0.27, 1],
    [0.27, 0.42],
    [0, 0.42],
  ],
  'С выступом': [
    [0, 0],
    [0.35, 0],
    [0.35, 0.2],
    [0.62, 0.2],
    [0.62, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],
  'С нишей': [
    [0, 0.18],
    [0.25, 0.18],
    [0.25, 0],
    [0.75, 0],
    [0.75, 0.18],
    [1, 0.18],
    [1, 1],
    [0, 1],
  ],
  'Со скосом': [
    [0, 0],
    [0.68, 0],
    [1, 0.32],
    [1, 1],
    [0, 1],
  ],
  'С эркером': [
    [0, 0.2],
    [0.16, 0.2],
    [0.33, 0],
    [0.67, 0],
    [0.84, 0.2],
    [1, 0.2],
    [1, 1],
    [0, 1],
  ],
}
export function preset(r: Room, name: string) {
  const c = extent(r.vertices)
  return reshape(
    r,
    templates[name].map(([x, z]) => vertex({ x: c.x + (x - 0.5) * r.w, z: c.z + (z - 0.5) * r.d })),
  )
}
// New topology has no matching IDs. Preserve openings using the closest feasible
// wall direction and position. Refuse the replacement if any opening cannot fit.
export function reattach(old: Room, r: Room) {
  const openings: Opening[] = []
  for (const o of old.openings) {
    const was = edge(old, o.wall)!
    const center = at(was, o.offset + o.w / 2)
    const choices = edges(r)
      .flatMap((e) => {
        const used = openings.filter((a) => a.wall === e.id)
        const start = clamp(along(e, center) - o.w / 2, 0, e.length - o.w)
        return [start, 0, ...used.map((a) => a.offset + a.w)]
          .filter(
            (t) =>
              t >= 0 &&
              t + o.w <= e.length + eps &&
              !used.some((a) => a.offset < t + o.w && t < a.offset + a.w),
          )
          .map((t) => ({
            cost: (1 - dot(was.u, e.u)) * 10000 + dist(center, at(e, t + o.w / 2)),
            wall: e.id,
            offset: t,
          }))
      })
      .sort((a, b) => a.cost - b.cost)
    if (!choices.length) return
    openings.push({ ...o, wall: choices[0].wall, offset: choices[0].offset })
  }
  return { ...r, openings }
}
export function planMapping(r: Room, mirror: boolean) {
  const c = extent(r.vertices)
  return (p: Point) =>
    mirror ? { x: 2 * c.x - p.x, z: p.z } : { x: c.x - (p.z - c.z), z: c.z + p.x - c.x }
}
export function transform(r: Room, mirror: boolean) {
  const map = planMapping(r, mirror)
  const v = r.vertices.map((p, i) => ({ ...p, ...map(mirror ? next(r.vertices, i + 1) : p) }))
  const openings = r.openings.map((o) =>
    mirror
      ? {
          ...o,
          offset: Math.max(0, span(r, o.wall) - o.offset - o.w),
          hinge: o.hinge === 'left' ? ('right' as const) : ('left' as const),
        }
      : o,
  )
  return {
    ...reshape(r, mirror ? v.reverse() : v),
    openings,
    obstacles: r.obstacles.map((o) => ({
      ...o,
      ...map(o),
      angle: wrap(mirror ? -o.angle : o.angle - 90),
    })),
  }
}
