import { type Project, type Lamp, type Lighting, type Room, type Point, clamp } from './model'
import {
  edges,
  edge,
  at,
  extent,
  direction,
  dist,
  offset,
  inside,
  gap,
  diff,
  dot,
  depth,
} from './outline'
import { hitBody } from './placement'

export function windows(room: Room) {
  return room.openings
    .flatMap((o) => {
      const e = edge(room, o.wall)
      return o.type === 'window' && e
        ? [
            {
              ...at(e, o.offset + o.w / 2, 40),
              y: o.sill + o.h / 2,
              n: e.n,
              w: o.w,
              h: o.h,
              area: o.w * o.h,
            },
          ]
        : []
    })
    .sort((a, b) => b.area - a.area)
}
export function fits(p: Project, l: Lamp) {
  return (
    l.y >= 80 &&
    l.y <= p.room.h &&
    inside(l, p.room) &&
    edges(p.room).every((e) => gap(e, l) >= 45) &&
    ![...p.items, ...p.room.obstacles].some(
      (o) => l.y > o.y - 40 && l.y < o.y + o.h + 40 && hitBody(o, l),
    )
  )
}
// Conservative line of sight against the room boundary and oriented furniture boxes.
export type Position = Point & { y: number }
export function clear(p: Project, a: Position, b: Position, pad = 0, skip?: Point) {
  for (const e of edges(p.room)) {
    const da = depth(e, a),
      db = depth(e, b)
    if (da * db >= 0) continue
    const t = da / (da - db)
    const s = dot(e.u, diff(a, e.a)) + t * dot(e.u, diff(b, a))
    if (s >= 0 && s <= e.length) return false
  }
  for (const o of [...p.items, ...p.room.obstacles]) {
    if (o === skip || Math.min(a.y, b.y) > o.y + o.h + pad || Math.max(a.y, b.y) < o.y - pad) continue
    const reach = (o.w + o.d) / 2 + pad * 2
    if (
      o.x < Math.min(a.x, b.x) - reach ||
      o.x > Math.max(a.x, b.x) + reach ||
      o.z < Math.min(a.z, b.z) - reach ||
      o.z > Math.max(a.z, b.z) + reach
    )
      continue
    const u = direction(-o.angle),
      n = { x: -u.z, z: u.x }
    let lo = 0,
      hi = 1
    function clip(x: number, d: number, r: number) {
      if (Math.abs(d) < 1e-7) return Math.abs(x) <= r + pad
      const l = (-r - pad - x) / d,
        h = (r + pad - x) / d
      lo = Math.max(lo, Math.min(l, h))
      hi = Math.min(hi, Math.max(l, h))
      return lo <= hi
    }
    const local = diff(a, o),
      delta = diff(b, a)
    if (
      clip(a.y - o.y - o.h / 2, b.y - a.y, o.h / 2) &&
      clip(dot(local, u), dot(delta, u), o.w / 2) &&
      clip(dot(local, n), dot(delta, n), o.d / 2)
    )
      return false
  }
  return true
}
export function positions(p: Project, y: number) {
  const box = extent(p.room.vertices)
  const list: Lamp[] = []
  for (let i = 1; i < 10; i++)
    for (let j = 1; j < 10; j++) {
      const l: Lamp = {
        x: Math.round(box.left + (box.w * i) / 10),
        z: Math.round(box.back + (box.d * j) / 10),
        y,
        kind: 'ceiling',
        power: 85,
        kelvin: 3400,
        enabled: true,
        angle: 0,
      }
      if (fits(p, l)) list.push(l)
    }
  return list
}
export function addLamp(p: Project, lamps: Lamp[], kind: Lamp['kind'], copy?: Lamp) {
  const center = extent(p.room.vertices)
  const y = copy?.y ?? (kind === 'lamp' ? Math.min(1250, p.room.h - 70) : p.room.h - 60)
  const cost = (a: Lamp) =>
    dist(a, copy ?? center) + lamps.reduce((s, b) => s + Math.max(0, 900 - dist(a, b)) * 2, 0)
  const pos = positions(p, y)
    .sort((a, b) => cost(a) - cost(b))
    .find((a) => lamps.every((l) => dist(a, l) > 125))
  return pos && { ...pos, ...copy, x: pos.x, z: pos.z, kind }
}
export function targets(p: Project) {
  return [...p.items]
    .sort((a, b) => b.w * b.h - a.w * a.h)
    .slice(0, 8)
    .map((o) => {
      const normal = direction(90 - o.angle)
      return { ...offset(o, normal, o.d / 2 + 30), y: o.y + o.h * 0.58, normal, o }
    })
}
export function schemes(p: Project) {
  const { room } = p,
    box = extent(room.vertices),
    pts = positions(p, room.h - 60),
    facades = targets(p),
    win = p.lighting?.outside === 'night' ? [] : windows(room)
  const goals = facades.length
    ? facades
    : pts
        .filter((_, i) => i % 12 === 0)
        .map((l) => ({ ...l, y: 800, normal: { x: 0, z: 0 }, o: undefined }))
  const places = [
    box,
    ...[0, 45, 90, 135, 180, 225, 270, 315].map((a) =>
      offset(box, direction(a), Math.min(box.w, box.d) * 0.29),
    ),
    ...facades.slice(0, 3).map((g) => offset(g, g.normal, 1050)),
  ]
  const lamps = places.map((q) =>
    pts.reduce<Lamp | undefined>((v, l) => (!v || dist(q, l) < dist(q, v) ? l : v), undefined),
  )
  const day = goals.map((g) =>
    win.reduce(
      (s, w) =>
        s +
        (clear(p, w, g, 0, g.o)
          ? (Math.min(1, w.area / 3e6) * 0.78) / (1 + (dist(w, g) / 3900) ** 2)
          : 0),
      0,
    ),
  )
  return places
    .map((_, i) => {
      const selected = [
        lamps[i],
        i > 0 ? lamps[1 + ((i + 3) % 8)] : undefined,
        i > 8 ? lamps[0] : undefined,
      ].filter((l, j, a): l is Lamp => !!l && a.indexOf(l) === j)
      const light: Lighting = {
        version: 1,
        mode: 'auto',
        outside: p.lighting?.outside ?? 'forest',
        daylight: win.length ? 84 : 0,
        power: win.length ? 48 : 89,
        kelvin: win.length ? 4200 : 3400,
        lamps: selected.map((l) => ({ ...l, kelvin: win.length ? 4200 : 3400 })),
      }
      const scores = goals.map((g, j) => {
        let sum = day[j],
          side = 0
        for (const l of selected) {
          if (!clear(p, l, g, 0, g.o)) continue
          const incidence = dot(g.normal, diff(l, g)) / Math.max(1, dist(l, g))
          const strength =
            ((light.power / 100) * (0.4 + 0.6 * Math.max(0, incidence)) * 2600000) /
            Math.max(900000, dist(l, g) ** 2 + (g.y - l.y) ** 2)
          sum += strength
          side += strength * Math.max(0, 1 - Math.abs(incidence - 0.63) * 2)
        }
        return 1 - Math.abs(0.72 - sum) + 0.24 * Math.min(0.5, side) - Math.max(0, sum - 1)
      })
      const score =
        scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length) +
        0.45 * Math.min(1, ...scores) -
        selected.length * 0.035
      return { light, score }
    })
    .sort((a, b) => b.score - a.score)
}
const defaults = new WeakMap<Room, Lighting>()
export function lighting(p: Project): Lighting {
  if (p.lighting) return p.lighting
  if (!defaults.has(p.room)) {
    const sun = windows(p.room).length
    const base: Lighting = {
      version: 1,
      mode: 'day',
      outside: 'forest',
      daylight: sun ? 84 : 0,
      power: sun ? 38 : 87,
      kelvin: 3900,
      lamps: [],
    }
    const lamp = addLamp(p, [], 'ceiling')
    if (lamp) base.lamps.push(lamp)
    defaults.set(p.room, base)
  }
  return defaults.get(p.room)!
}
export function preset(p: Project, mode: Lighting['mode']): Lighting {
  const cur = lighting(p)
  const { daylight, power, kelvin, lamps, outside } = cur
  const manual = cur.mode === 'manual' ? { daylight, power, kelvin, lamps, outside } : cur.manual
  if (mode === 'manual') return { ...cur, ...manual, manual: undefined, mode }
  const best = schemes(
    mode === 'day' && outside === 'night' ? { ...p, lighting: { ...cur, outside: 'city' } } : p,
  )[0].light
  if (mode === 'auto')
    return {
      ...best,
      manual,
      daylight: outside === 'night' ? 0 : best.daylight,
      power: outside === 'night' ? 85 : best.power,
    }
  const temperature = mode === 'day' ? 5000 : 2750
  return {
    ...best,
    manual,
    mode,
    outside: mode === 'day' && outside === 'night' ? 'city' : outside,
    lamps: best.lamps.map((l) => ({ ...l, kelvin: temperature })),
    daylight: best.daylight ? (mode === 'day' ? 100 : outside === 'night' ? 0 : 9) : 0,
    power: mode === 'evening' ? 84 : best.daylight ? 21 : 88,
    kelvin: temperature,
  }
}
export function temperature(k: number) {
  const t = k / 100
  return [
    t <= 66 ? 255 : 329.698 * (t - 60) ** -0.1332,
    t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755,
    t >= 66 ? 255 : 138.52 * Math.log(t - 10) - 305.04,
  ].map((v) => clamp(v / 255, 0, 1))
}
