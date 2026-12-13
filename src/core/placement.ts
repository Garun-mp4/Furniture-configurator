import { clamp, rad, span, type Item, type Room, type Project, type Opening } from './model'
export function bounds(o: Item) {
  const c = Math.abs(Math.cos(rad(o.angle))),
    s = Math.abs(Math.sin(rad(o.angle)))
  return { x: (o.w * c + o.d * s) / 2, z: (o.d * c + o.w * s) / 2 }
}
export function distances(o: Item, r: Room) {
  const b = bounds(o)
  return [r.w / 2 + o.x - b.x, r.w / 2 - o.x - b.x, r.d / 2 + o.z - b.z, r.d / 2 - o.z - b.z]
}
export function overlaps(a: Item, b: Item) {
  if (a.y >= b.y + b.h || b.y >= a.y + a.h) return false
  for (const angle of [a.angle, b.angle]) {
    const c = Math.cos(rad(angle)),
      s = Math.sin(rad(angle)),
      dx = a.x - b.x,
      dz = a.z - b.z
    const p = bounds({ ...a, angle: a.angle - angle }),
      q = bounds({ ...b, angle: b.angle - angle })
    if (Math.abs(dx * c - dz * s) >= p.x + q.x - 0.01 || Math.abs(dx * s + dz * c) >= p.z + q.z - 0.01)
      return false
  }
  return true
}
export function problem(o: Item, p: Project) {
  if (o.h + o.y > p.room.h || Math.min(...distances(o, p.room)) < -0.01)
    return 'За границей комнаты. Сдвиньте предмет или измените размеры.'
  if (p.items.some((b) => b.id !== o.id && overlaps(o, b)))
    return 'Предметы пересекаются. Сдвиньте один из них.'
  return ''
}
export function snap(o: Item, p: Project) {
  const b = bounds(o),
    xs = [-p.room.w / 2 + b.x, p.room.w / 2 - b.x],
    zs = [-p.room.d / 2 + b.z, p.room.d / 2 - b.z]
  for (const other of p.items) {
    if (other.id === o.id) continue
    const v = bounds(other)
    if (Math.abs(o.z - other.z) < b.z + v.z + 75)
      xs.push(other.x - v.x - b.x, other.x + v.x + b.x, other.x + v.x - b.x, other.x - v.x + b.x)
    if (Math.abs(o.x - other.x) < b.x + v.x + 75)
      zs.push(other.z - v.z - b.z, other.z + v.z + b.z, other.z + v.z - b.z, other.z - v.z + b.z)
  }
  const nearest = (v: number, list: number[]) =>
    list.reduce(
      (best, n) =>
        Math.abs(n - v) < Math.min(60, best === v ? Infinity : Math.abs(best - v)) ? n : best,
      v,
    )
  return { ...o, x: nearest(o.x, xs), z: nearest(o.z, zs) }
}
export function findPlace(o: Item, p: Project) {
  const b = bounds(o),
    maxX = p.room.w / 2 - b.x,
    maxZ = p.room.d / 2 - b.z
  if (maxX < -0.01 || maxZ < -0.01 || o.y + o.h > p.room.h) return
  const x = clamp(o.x, -maxX, maxX),
    z = clamp(o.z, -maxZ, maxZ)
  const first = x === o.x && z === o.z ? o : { ...o, x, z }
  if (!problem(first, p)) return first
  const xs = [x, maxX, -maxX],
    zs = [z, maxZ, -maxZ]
  for (const v of p.items) {
    const q = bounds(v)
    xs.push(v.x + b.x + q.x, v.x - b.x - q.x)
    zs.push(v.z + b.z + q.z, v.z - b.z - q.z)
  }
  for (const sx of xs)
    for (const sz of zs) {
      const test = { ...o, x: sx, z: sz }
      if (!problem(test, p)) return test
    }
  for (let z = -maxZ; z <= maxZ; z += 125)
    for (let x = -maxX; x <= maxX; x += 125) {
      const test = { ...o, x, z }
      if (!problem(test, p)) return test
    }
}
export const roomLimits = { w: [1500, 15000], h: [2100, 5500], d: [1500, 15000] }
export function validOpening(o: Opening, r: Room) {
  return (
    o.offset >= 0 &&
    o.offset + o.w <= span(r, o.wall) &&
    o.w >= 350 &&
    o.h >= (o.type === 'door' ? 1700 : 350) &&
    o.sill + o.h <= r.h &&
    (o.type === 'window' || !o.sill) &&
    !r.openings.some(
      (b) =>
        b.id !== o.id && b.wall === o.wall && o.offset < b.offset + b.w && b.offset < o.offset + o.w,
    )
  )
}
export function resizeRoom(p: Project, r: Room) {
  const next = { ...p, room: r, items: [] as Item[] }
  if (r.openings.some((o) => !validOpening(o, r))) return
  for (const item of p.items) {
    const placed = findPlace(item, next)
    if (!placed) return
    next.items.push(placed)
  }
  return next
}
