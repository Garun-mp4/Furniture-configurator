import {
  clamp,
  rad,
  type Item,
  type Room,
  type Project,
  type Opening,
  type Obstacle,
  type Point,
} from './model'
import {
  along,
  at,
  depth,
  diff,
  direction,
  dist,
  dot,
  edge,
  edges,
  eps,
  extent,
  gap,
  inside,
  invalidOutline,
  next,
  offset,
  recess,
  segment,
  span,
  wrap,
  degrees,
  type Edge,
  type Segment,
} from './outline'
import { hitsSwing } from './door'
import { catalog, family, limits, normalize } from './catalog'
type Body = Item | Obstacle
const round = (o: Body) => 'kind' in o && (o.kind === 'pipe' || o.kind === 'round')
export function bounds(o: Body) {
  const c = Math.abs(Math.cos(rad(o.angle))),
    s = Math.abs(Math.sin(rad(o.angle)))
  return round(o)
    ? { x: o.w / 2, z: o.w / 2 }
    : { x: (o.w * c + o.d * s) / 2, z: (o.d * c + o.w * s) / 2 }
}
export function footprint(o: Body) {
  const u = direction(-o.angle),
    n = { x: -u.z, z: u.x }
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([x, z]) => offset(offset(o, u, (x * o.w) / 2), n, (z * o.d) / 2))
}
export function hitBody(o: Body, p: Point) {
  if (round(o)) return dist(o, p) <= o.w / 2
  const u = direction(-o.angle),
    q = diff(p, o)
  return Math.abs(dot(u, q)) <= o.w / 2 && Math.abs(dot({ x: -u.z, z: u.x }, q)) <= o.d / 2
}
// Clip a wall segment against the open rectangle. Testing corners alone misses
// thin intrusions that enter and leave through the same side of the furniture.
function cuts(e: Segment, o: Body) {
  const u = direction(-o.angle)
  let lo = 0,
    hi = e.length
  for (const [a, half] of [
    [u, o.w / 2 - eps],
    [{ x: -u.z, z: u.x }, o.d / 2 - eps],
  ] as const) {
    const pos = dot(a, diff(e.a, o)),
      speed = dot(a, e.u)
    if (Math.abs(speed) < 1e-10) {
      if (Math.abs(pos) >= half) return false
      continue
    }
    const t1 = (-half - pos) / speed,
      t2 = (half - pos) / speed
    lo = Math.max(lo, Math.min(t1, t2))
    hi = Math.min(hi, Math.max(t1, t2))
    if (hi <= lo) return false
  }
  return true
}
export function within(o: Body, r: Room) {
  if (o.y < 0 || o.y + o.h > r.h + eps || !inside(o, r)) return false
  return !edges(r).some((e) => (round(o) ? gap(e, o) < o.w / 2 - eps : cuts(e, o)))
}
export function overlaps(a: Body, b: Body) {
  if (a.y >= b.y + b.h || b.y >= a.y + a.h) return false
  if (round(a) || round(b)) {
    if (round(a) && round(b)) return dist(a, b) < (a.w + b.w) / 2 - eps
    const [disk, box] = round(a) ? [a, b] : [b, a]
    const u = direction(-box.angle),
      q = diff(disk, box)
    return (
      Math.hypot(
        Math.max(0, Math.abs(dot(q, u)) - box.w / 2),
        Math.max(0, Math.abs(dot(q, { x: -u.z, z: u.x })) - box.d / 2),
      ) <
      disk.w / 2 - eps
    )
  }
  for (const angle of [a.angle, b.angle]) {
    const c = Math.cos(rad(angle)),
      s = Math.sin(rad(angle)),
      dx = a.x - b.x,
      dz = a.z - b.z
    const p = bounds({ ...a, angle: a.angle - angle }),
      q = bounds({ ...b, angle: b.angle - angle })
    if (Math.abs(dx * c - dz * s) >= p.x + q.x - eps || Math.abs(dx * s + dz * c) >= p.z + q.z - eps)
      return false
  }
  return true
}
export function distances(o: Body, r: Room) {
  const b = bounds(o),
    box = extent(r.vertices)
  return [o.x - b.x - box.left, box.right - o.x - b.x, o.z - b.z - box.back, box.front - o.z - b.z].map(
    (d) => (Math.abs(d) < eps ? 0 : d),
  )
}
export function wallGap(o: Body, e: Edge) {
  if (round(o)) return gap(e, o) - o.w / 2
  const corners = footprint(o)
  return Math.min(
    ...corners.flatMap((p, i) => {
      const side = segment(p, next(corners, i + 1))
      return [gap(e, p), gap(side, e.a), gap(side, e.b)]
    }),
  )
}
export function nearestWall(o: Body, r: Room) {
  return edges(r)
    .map((e) => ({ e, d: wallGap(o, e) }))
    .sort((a, b) => a.d - b.d)[0]
}
export function aligned(o: Body, e: Edge, center = false) {
  const t = center ? e.length / 2 : clamp(along(e, o), o.w / 2, Math.max(o.w / 2, e.length - o.w / 2))
  return { ...at(e, t, o.d / 2), angle: wrap(-degrees(e.u)) }
}
export function blocks(o: Body, a: Opening, r: Room) {
  if (o.y >= a.sill + a.h || o.y + o.h <= a.sill) return false
  const e = edge(r, a.wall)!
  if (a.type === 'door' && (round(o) ? hitsSwing(a, e, [o], o.w / 2) : hitsSwing(a, e, footprint(o))))
    return true
  // Leave a clear threshold even if the leaf swings away from the furniture.
  const d = 140
  const zone: Obstacle = {
    id: a.id,
    kind: 'partition',
    ...at(e, a.offset + a.w / 2, d / 2),
    w: a.w,
    d,
    angle: -degrees(e.u),
    h: a.h,
    y: a.sill,
  }
  return overlaps(o, zone)
}
export function blocked(o: Body, r: Room) {
  return r.openings.find((a) => blocks(o, a, r))
}
export function fitOptions(o: Item, r: Room, clearance: number) {
  if (o.asset || catalog[o.sku].fixed) return []
  const [min, max] = limits[family(o)]
  return edges(r)
    .flatMap((e) => {
      const f = recess(r, e),
        w = Math.floor(e.length - 2 * clearance + eps)
      if (!f || f.depth >= 0) return []
      const error =
        w < min || w > max ? 'Ширина изделия должна быть от ' + min + ' до ' + max + ' мм.' : ''
      const item = normalize({ ...o, w, ...aligned(o, e, true) })
      return [{ e, item, w, error, depth: -f.depth, distance: dist(o, item) }]
    })
    .sort((a, b) => a.distance - b.distance)
}
function mounted(o: Body, r: Room) {
  if (!('sku' in o) || o.sku !== 'wall-glb') return true
  const facing = direction(-o.angle)
  return edges(r).some(
    (e) =>
      dot(e.u, facing) > 0.999999 &&
      Math.abs(depth(e, o) - o.d / 2) < 1 &&
      along(e, o) >= o.w / 2 - 1 &&
      along(e, o) <= e.length - o.w / 2 + 1,
  )
}
export function problem(o: Item, p: Project) {
  if (!within(o, p.room)) return 'За границей комнаты. Сдвиньте предмет или измените размеры.'
  if (!mounted(o, p.room)) return 'Выровняйте заднюю сторону модели вдоль стены.'
  if (p.room.obstacles.some((b) => overlaps(o, b))) return 'Здесь препятствие. Сместите предмет.'
  if (p.items.some((b) => b.id !== o.id && overlaps(o, b)))
    return 'Предметы пересекаются. Сдвиньте один из них.'
  return ''
}
export function snap(o: Item, p: Project) {
  const b = bounds(o),
    xs: number[] = [],
    zs: number[] = []
  for (const other of [...p.items, ...p.room.obstacles]) {
    if (other.id === o.id) continue
    const v = bounds(other)
    if (Math.abs(o.z - other.z) < b.z + v.z + 75)
      xs.push(other.x - v.x - b.x, other.x + v.x + b.x, other.x + v.x - b.x, other.x - v.x + b.x)
    if (Math.abs(o.x - other.x) < b.x + v.x + 75)
      zs.push(other.z - v.z - b.z, other.z + v.z + b.z, other.z + v.z - b.z, other.z - v.z + b.z)
  }
  const nearest = (v: number, list: number[]) =>
    list.filter((n) => Math.abs(n - v) < 60).sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0] ?? v
  let q = { ...o, x: nearest(o.x, xs), z: nearest(o.z, zs) }
  const used: Point[] = []
  // A parallel wall takes priority over a perpendicular end touching a bevel.
  const axis = direction(-o.angle)
  const order = [...edges(p.room)].sort((a, b) => Math.abs(dot(b.u, axis)) - Math.abs(dot(a.u, axis)))
  for (const e of order) {
    if (used.some((u) => Math.abs(dot(u, e.n)) > 0.01)) continue
    const corners = footprint(q),
      ts = corners.map((v) => along(e, v))
    if (Math.max(...ts) < 0 || Math.min(...ts) > e.length || depth(e, q) < 0) continue
    const delta = Math.min(...corners.map((v) => depth(e, v)))
    if (Math.abs(delta) < 60) {
      q = { ...q, ...offset(q, e.n, -delta) }
      used.push(e.n)
    }
  }
  return problem(q, p) && !problem(o, p) ? o : q
}
export function findPlace<T extends Body>(o: T, p: Project) {
  const r = p.room,
    b = bounds(o),
    box = extent(r.vertices)
  if (b.x * 2 > r.w + eps || b.z * 2 > r.d + eps || o.y + o.h > r.h) return
  const x = clamp(o.x, box.left + b.x, box.right - b.x),
    z = clamp(o.z, box.back + b.z, box.front - b.z)
  const first = x === o.x && z === o.z ? o : { ...o, x, z }
  const occupied = [...p.items, ...r.obstacles].filter((v) => v.id !== o.id)
  const free = (v: T) => within(v, r) && mounted(v, r) && !occupied.some((a) => overlaps(v, a))
  if (free(first)) return first
  // When a room is reshaped, first try keeping the back of each piece along a parallel wall.
  const facing = direction(-o.angle)
  const alongWall = edges(r)
    .filter((e) => e.length >= o.w && dot(e.u, facing) > 0.999999)
    .map((e) => ({ ...o, ...aligned(o, e) }))
    .sort((a, b) => dist(o, a) - dist(o, b))
  const near = alongWall.find((v) => free(v) && !blocked(v, r))
  if (near) return near
  const xs = [x, box.right - b.x, box.left + b.x],
    zs = [z, box.front - b.z, box.back + b.z]
  for (const v of occupied) {
    const q = bounds(v)
    xs.push(v.x + b.x + q.x, v.x - b.x - q.x)
    zs.push(v.z + b.z + q.z, v.z - b.z - q.z)
  }
  for (const e of edges(r)) {
    const normalRadius = round(o) ? b.x : -Math.min(...footprint(o).map((q) => dot(diff(q, o), e.n)))
    for (const t of [clamp(along(e, o), 0, e.length), e.length / 2]) {
      const test = { ...o, ...at(e, t, normalRadius) }
      if (free(test)) return test
    }
  }
  for (const sx of xs.slice(0, 45))
    for (const sz of zs.slice(0, 45)) {
      const test = { ...o, x: sx, z: sz }
      if (free(test)) return test
    }
  for (let z = box.back + b.z; z <= box.front - b.z; z += 125)
    for (let x = box.left + b.x; x <= box.right - b.x; x += 125) {
      const test = { ...o, x, z }
      if (free(test)) return test
    }
}
export const roomLimits = { w: [1500, 15000], h: [2100, 5500], d: [1500, 15000] }
export function validOpening(o: Opening, r: Room) {
  return (
    o.offset >= 0 &&
    o.offset + o.w <= span(r, o.wall) + eps &&
    o.w >= 350 &&
    o.h >= (o.type === 'door' ? 1700 : 350) &&
    o.sill + o.h <= r.h &&
    (o.type === 'window' || !o.sill) &&
    !r.openings.some(
      (b) =>
        b.id !== o.id &&
        b.wall === o.wall &&
        o.offset < b.offset + b.w - eps &&
        b.offset < o.offset + o.w - eps,
    )
  )
}
export function invalidRoom(r: Room) {
  const error = invalidOutline(r)
  if (error) return error
  if (r.h < 2100 || r.h > 5500) return 'Высота потолка от 2 100 до 5 500 мм.'
  if (r.openings.length > 24 || r.openings.some((o) => !validOpening(o, r)))
    return 'Проём не помещается. Передвиньте окно или дверь.'
  if (
    r.obstacles.length > 80 ||
    r.obstacles.some(
      (a, i) =>
        Math.min(a.w, a.d, a.h) < 20 ||
        (round(a) && a.w !== a.d) ||
        !within(a, r) ||
        r.obstacles.slice(0, i).some((b) => overlaps(a, b)),
    )
  )
    return 'Проверьте размер и положение препятствий.'
  return ''
}
export function resizeRoom(p: Project, r: Room) {
  if (invalidRoom(r)) return
  const fixed = p.items.filter(
    (o) => within(o, r) && mounted(o, r) && !r.obstacles.some((a) => overlaps(o, a)),
  )
  const next = { ...p, room: r, items: [...fixed] }
  for (const item of p.items) {
    if (fixed.includes(item)) continue
    const placed = findPlace(item, next)
    if (!placed) return
    next.items.push(placed)
  }
  return { ...next, items: p.items.map((o) => next.items.find((v) => v.id === o.id)!) }
}
