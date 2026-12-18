import { type Project, type Lamp, type Lighting, type Room, type Point, clamp, finishes } from './model'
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
function candidates(p: Project, y: number) {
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
      list.push(l)
    }
  return list
}
export function positions(p: Project, y: number) {
  return candidates(p, y).filter((l) => fits(p, l))
}
export function addLamp(p: Project, lamps: Lamp[], kind: Lamp['kind'], copy?: Lamp) {
  const center = extent(p.room.vertices)
  const y = copy?.y ?? (kind === 'lamp' ? Math.min(1250, p.room.h - 70) : p.room.h - 60)
  const cost = (a: Lamp) =>
    dist(a, copy ?? center) + lamps.reduce((s, b) => s + Math.max(0, 900 - dist(a, b)) * 2, 0)
  const pos = candidates(p, y)
    .map((l) => ({ l, score: cost(l) }))
    .sort((a, b) => a.score - b.score)
    .find(({ l }) => lamps.every((other) => dist(l, other) > 125) && fits(p, l))?.l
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
// The renderer sums lamp powers for both direct and bounce light. Share the
// standard 85% ceiling lamp between a key and softer fills, even at low quality.
const shares = [[], [85], [56, 29], [48, 23, 14]]

function roomPower(room: Room, daylight: number, hasWindow: boolean) {
  const hex = room.wallColor || finishes[room.wall][1]
  const rgb = parseInt(hex.slice(1), 16)
  // Bounded corrections in slider units. Dark walls return less fill, and a
  // high ceiling puts the key further away. Don't compensate for black furniture.
  const tone = (0.213 * (rgb >> 16) + 0.715 * ((rgb >> 8) & 255) + 0.072 * (rgb & 255)) / 255
  const bounce = clamp((0.82 - tone) * 18, -3, 11)
  const height = clamp((room.h - 2750) / 100, -5, 9)
  const base = hasWindow ? 38 + clamp((0.45 - daylight) * 26, -8, 12) : 89
  return Math.round(clamp(base + bounce + height, 24, 100))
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
  const mean = day.reduce((a, b) => a + b, 0) / Math.max(1, day.length)
  // A single window can be frontal for one cabinet and lateral for its
  // neighbour. Weight by visible facade area, not by a fixed wall name.
  const lateral =
    win.length === 1
      ? facades.map(
          (g, j) => clamp(1 - Math.abs(dot(g.normal, win[0].n)) * 1.6, 0, 1) * clamp(day[j] / 0.4, 0, 1),
        )
      : []
  const sideLight =
    lateral.reduce((s, v, j) => s + v * facades[j].o.w * facades[j].o.h, 0) /
    Math.max(
      1,
      facades.reduce((s, g) => s + g.o.w * g.o.h, 0),
    )
  const power = Math.round(roomPower(room, mean, !!win.length) * (1 - 0.12 * sideLight))
  const contrast = win.length ? Math.round(75 - 26 * sideLight) : 55
  const kelvin = win.length ? 4200 : 3600
  return places
    .map((_, i) => {
      const selected = [
        lamps[i],
        i > 0 ? lamps[1 + ((i + 3) % 8)] : undefined,
        i > 8 ? lamps[0] : undefined,
      ].filter((l, j, a): l is Lamp => !!l && a.indexOf(l) === j)
      if (sideLight > 0.25 && selected.length > 1) {
        // Put the strongest source farthest from the window.
        selected.sort((a, b) => dot(diff(b, a), win[0].n))
      }
      const light: Lighting = {
        version: 1,
        mode: 'auto',
        outside: p.lighting?.outside ?? 'brooklyn',
        daylight: win.length ? 84 : 0,
        contrast,
        power,
        kelvin,
        lamps: selected.map((l, j) => ({ ...l, kelvin, power: shares[selected.length][j] })),
      }
      const scores = goals.map((g, j) => {
        const weight = lateral[j] ?? 0
        let sum = day[j],
          side = 0
        for (const l of light.lamps) {
          if (!clear(p, l, g, 0, g.o)) continue
          const distance = dist(l, g)
          const incidence = dot(g.normal, diff(l, g)) / Math.max(1, distance)
          // A downward-facing lamp behind a facade cannot light its front.
          const facing = 0.4 + 0.6 * Math.max(0, incidence)
          const gain = facing * (1 - weight) + weight * Math.max(0, incidence)
          const strength =
            ((light.power / 100) * (l.power / 100) * gain * 2600000) /
            Math.max(900000, distance ** 2 + (g.y - l.y) ** 2)
          sum += strength
          side += strength * Math.max(0, 1 - Math.abs(incidence - 0.63) * 2)
        }
        const excess = Math.max(0, sum - 0.62)
        return (
          1 -
          Math.abs(0.62 - sum) +
          0.5 * Math.min(0.4, side) -
          Math.max(0, sum - 0.92) -
          weight * excess
        )
      })
      // Favour fill across the room from the window. Avoid concentrating two
      // beams on a single panel even when the average score looks good.
      const fill = sideLight
        ? light.lamps.reduce((s, l, j) => {
            const reach = dot(diff(l, box), win[0].n) / Math.max(1, Math.min(box.w, box.d) * 0.3)
            const overlap = light.lamps.slice(0, j).some((a) => dist(l, a) < room.h * 0.32)
            return s + (l.power / 85) * (0.16 * clamp(reach, -1, 1) - (overlap ? 0.62 : 0))
          }, 0)
        : 0
      const score =
        scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length) +
        sideLight * fill +
        0.45 * Math.min(1, ...scores) -
        selected.length * 0.008
      return { light, score }
    })
    .sort((a, b) => b.score - a.score)
}
const defaults = new WeakMap<Project, Lighting>()
export function lighting(p: Project): Lighting {
  if (p.lighting) return p.lighting
  if (!defaults.has(p)) {
    const sun = windows(p.room).length
    const base: Lighting = {
      version: 1,
      mode: 'day',
      outside: 'brooklyn',
      daylight: sun ? 84 : 0,
      power: sun ? 38 : 87,
      kelvin: 3900,
      lamps: [],
    }
    const lamp = addLamp(p, [], 'ceiling')
    if (lamp) base.lamps.push(lamp)
    defaults.set(p, base)
  }
  return defaults.get(p)!
}
export function preset(p: Project, mode: Lighting['mode']): Lighting {
  const cur = lighting(p)
  const { version, mode: currentMode, manual: saved, ...settings } = cur
  const { outside } = settings
  const manual = currentMode === 'manual' ? settings : saved
  if (mode === 'manual') return { version, mode, ...(manual ?? settings) }
  const best = schemes(
    mode === 'day' && outside === 'night' ? { ...p, lighting: { ...cur, outside: 'city' } } : p,
  )[0].light
  if (mode === 'auto') return { ...best, manual }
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
