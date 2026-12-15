import type { Item, Project, Point } from './model'
import { family } from './catalog'
import { edges, degrees, extent, at, gap, dist, along, offset, direction, wrap, depth } from './outline'
import { aligned, blocked, findPlace, problem, snap, nearestWall } from './placement'

export function placementIssue(o: Item, p: Project) {
  if (o.h + o.y > p.room.h) return 'Выше потолка. Уменьшите высоту.'
  const collision = problem(o, p)
  if (collision) return collision
  const opening = blocked(o, p.room)
  if (opening) return opening.type === 'door' ? 'Здесь не откроется дверь.' : 'Предмет перекрывает окно.'
  if (family(o) === 'wall' && nearestWall(o, p.room).d > 1) return 'Подвиньте полку к стене.'
  return ''
}

export function droppedAt(item: Item, point: Point, p: Project, magnet: boolean) {
  const o = { ...item, x: Math.round(point.x), z: Math.round(point.z) }
  const shelf = family(o) === 'wall'
  if (magnet || shelf) {
    const wall = edges(p.room)
      .filter(
        (e) =>
          e.length >= o.w &&
          depth(e, o) >= -100 &&
          gap(e, o) < o.d / 2 + (shelf ? 500 : 160) &&
          along(e, o) > -60 &&
          along(e, o) < e.length + 60,
      )
      .sort((a, b) => gap(a, o) - gap(b, o))[0]
    if (wall) return { ...o, ...aligned(o, wall) }
    if (magnet) return snap(o, p)
  }
  return o
}

// Reuse the comparison spot, including the back edge when depth changes.
export function compareAt(o: Item, previous: Item, p: Project) {
  const same = { ...o, x: previous.x, z: previous.z, angle: previous.angle }
  const wall = nearestWall(previous, p.room)
  if (wall.d < 1 && Math.abs(depth(wall.e, previous) - previous.d / 2) < 1) {
    const flush = { ...same, ...aligned(same, wall.e) }
    if (!placementIssue(flush, p)) return flush
  }
  if (!placementIssue(same, p)) return same
}

export function suggestPlace(item: Item, p: Project, previous?: Item) {
  const r = p.room,
    center = extent(r.vertices),
    kind = family(item)
  if (item.asset && item.y + item.h > r.h) return
  const o = { ...item, y: Math.max(0, Math.min(item.y, r.h - item.h)) }
  if (o.h > r.h) return
  const comparison = previous && compareAt(o, previous, p)
  if (comparison) return comparison
  const atCenter = { ...o, x: center.x, z: center.z }
  if (kind === 'dining' && !placementIssue(atCenter, p)) return atCenter
  let best: Item | undefined,
    score = Infinity
  function consider(v: Item, weight: number) {
    if (weight >= score || placementIssue(v, p)) return
    // Prefer a free strip in front of drawers and doors.
    if (kind === 'chest' || kind === 'wardrobe' || kind === 'night') {
      const strip = { ...v, ...offset(v, direction(90 - v.angle), v.d / 2 + 250), d: 500 }
      if (problem(strip, p)) weight += 8000
    }
    if (weight < score) {
      score = weight
      best = v
    }
  }
  for (const e of edges(r)) {
    if (e.length < o.w) continue
    const windows = r.openings.filter((a) => a.wall === e.id && a.type === 'window')
    const ts = new Set([e.length / 2, o.w / 2, e.length - o.w / 2])
    for (const a of windows) {
      ts.add(a.offset + a.w / 2)
      ts.add(a.offset - o.w / 2 - 50)
      ts.add(a.offset + a.w + o.w / 2 + 50)
    }
    for (let t = o.w / 2; t < e.length - o.w / 2; t += 200) ts.add(t)
    for (const t of ts) {
      if (t < o.w / 2 || t > e.length - o.w / 2) continue
      const v = { ...o, ...at(e, t, o.d / 2), angle: wrap(-degrees(e.u)) }
      const windowGap =
        kind === 'desk' ? Math.min(12000, ...windows.map((a) => Math.abs(t - a.offset - a.w / 2))) : 0
      consider(
        v,
        kind === 'dining' ? dist(v, center) : Math.abs(t - e.length / 2) * 0.4 + windowGap + e.i * 20,
      )
    }
  }
  if (best && score < 8000 && kind !== 'dining') return best
  if (kind !== 'wall') {
    for (const angle of [0, 90]) {
      const free = findPlace({ ...atCenter, angle }, p)
      if (free) consider(free, kind === 'dining' ? dist(center, free) : 6500)
    }
  }
  return best
}
