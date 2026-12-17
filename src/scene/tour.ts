import { PerspectiveCamera, Vector3 } from 'three'
import { type Project, type Point, clamp } from '../core/model'
import { clear, targets, lighting, type Position } from '../core/lighting'
import { extent, dist, offset, edges, gap, inside, dot, diff } from '../core/outline'

export const duration = 12
export const tourAspect = 20 / 9
export type Shot = {
  subject?: string
  start: Position
  end: Position
  look: Position
  follow: Point
  fov: number
  outside: boolean
}
export function cameraSafe(p: Project, a: Position, b: Position) {
  const wall = edges(p.room)
  if (
    ![a, b].every(
      (v) =>
        inside(v, p.room) && v.y > 130 && v.y < p.room.h - 130 && wall.every((e) => gap(e, v) > 175),
    )
  )
    return false
  if (!clear(p, a, b, 120)) return false
  const lamps = lighting(p).lamps
  const steps = Math.ceil(dist(a, b) / 60)
  for (let i = 0; i <= steps; i++) {
    const t = i / Math.max(1, steps),
      v = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }
    if (
      wall.some((e) => gap(e, v) < 140) ||
      lamps.some(
        (l) =>
          (l.kind === 'lamp' ? a.y + (b.y - a.y) * t < l.y + 190 : a.y + (b.y - a.y) * t > l.y - 190) &&
          dist(l, v) < 250,
      )
    )
      return false
  }
  return true
}
function overview(p: Project): Shot {
  const c = extent(p.room.vertices),
    radius = Math.hypot(c.w, c.d, p.room.h)
  const pos = (k: number) => ({
    x: c.x + radius * k,
    y: p.room.h * 0.5 + radius * 0.85,
    z: c.z + radius * 1.04,
  })
  return {
    start: pos(-0.46),
    end: pos(-0.24),
    look: { x: c.x, y: p.room.h * 0.38, z: c.z },
    follow: { x: 0, z: 0 },
    fov: 48,
    outside: true,
  }
}
export function storyboard(p: Project) {
  const c = extent(p.room.vertices),
    main = targets(p)
  const scenes: Shot[] = []
  if (!main.length) {
    // Find a genuine interior point even for a concave or triangular plan.
    for (const e of edges(p.room)) {
      const a = offset(offset(e.a, e.u, e.length / 2), e.n, 300)
      const start = { ...a, y: p.room.h * 0.48 },
        end = { ...offset(a, e.n, 320), y: start.y }
      if (cameraSafe(p, start, end)) {
        scenes.push({
          start,
          end,
          look: { ...offset(a, e.n, 1200), y: p.room.h * 0.44 },
          follow: { x: 0, z: 0 },
          fov: 62,
          outside: false,
        })
        if (scenes.length === 3) break
      }
    }
  }
  for (const [i, range, angle, speed, fov] of [
    [0, 1.43, 0, 0.085, 45],
    [1, 0.64, 0.5, 0.44, 44],
    [2, 0.31, -0.42, 0.34, 41],
    [0, 1.15, 0.28, 0.16, 54],
  ]) {
    if (!main.length) break
    const candidates: { score: number; shot: Shot }[] = []
    for (const [rank, g] of main.slice(0, 4).entries()) {
      const { o, normal: n } = g
      const u = { x: n.z, z: -n.x }
      const detail = range < 0.4
      const tabletop = o.decor && o.h < 1100 && !o.y
      const eye = clamp(
        tabletop ? o.h + (detail ? 335 : 500) : o.y + (i === 0 ? 0.51 : detail ? 0.51 : 0.61) * o.h,
        Math.min(875, p.room.h * 0.48),
        p.room.h * 0.72,
      )
      const look = { x: g.x, z: g.z, y: detail ? eye : clamp(g.y, eye - 340, eye + 320) }
      if (tabletop) look.y = o.h + (detail ? 212 : 110)
      const desired = clamp(
        Math.max(o.h, o.w * 0.64) * range,
        detail ? (tabletop ? 880 : 740) : 1250,
        Math.hypot(c.w, c.d) * 0.9,
      )
      for (const side of [angle, -angle, 0, 0.74, -0.74]) {
        for (const factor of [1.18, 1, 0.78, 0.56, 0.37]) {
          const d = desired * factor
          if (d < 370) continue
          const center = i === 0 ? clamp(dot(diff(c, g), u), -d * 0.14, d * 0.14) : 0
          const origin = offset(offset(g, n, d), u, side * d + center)
          const shift = d * speed * (i === 1 ? -1 : 1)
          const start = { ...offset(origin, u, -shift / 2), y: eye + (i === 0 ? 0 : 35) }
          const end = { ...offset(origin, u, shift / 2), y: eye - (i === 0 ? 0 : 35) }
          if (!clear(p, start, g, 0, o) || !clear(p, end, g, 0, o) || !cameraSafe(p, start, end))
            continue
          const follow = { x: u.x * shift * 0.37, z: u.z * shift * 0.37 }
          const aim = i === 0 ? { ...offset(look, u, center), y: eye } : look
          const visible =
            range < 1
              ? 0
              : main.filter((v) => clear(p, start, v, 0, v.o) && dot(n, diff(start, v)) > 0).length
          const height = 2 * d * Math.tan((fov * Math.PI) / 360)
          const crop = range < 1 ? 0 : Math.max(0, Math.max(o.h, o.w / tourAspect) / height - 0.91)
          const score =
            visible * 0.48 -
            crop * 3 -
            Math.abs(factor - 1) * 2 -
            Math.abs(side - angle) * 0.38 -
            rank * 0.16 +
            (rank === i ? 0.92 : 0) +
            (i > 0 && o.decor ? 0.28 : 0) +
            (i === 1 && o.decor && (o.sku === 'desk' || o.sku === 'office') ? 1.15 : 0)
          candidates.push({
            score,
            shot: { subject: o.id, start, end, look: aim, follow, fov, outside: false },
          })
        }
      }
    }
    candidates.sort((a, b) => b.score - a.score)
    const top = candidates.find(({ shot }) => scenes.every((s) => dist(s.start, shot.start) > 170))?.shot
    if (top) scenes.push(top)
  }
  if (!scenes.length) scenes.push(overview(p))
  return scenes
}
export function frame(camera: PerspectiveCamera, shots: Shot[], sec: number) {
  const pos = clamp(sec / duration, 0, 0.9999999) * shots.length
  const shot = shots[Math.floor(pos)],
    f = pos % 1,
    t = f * f * (3 - 2 * f)
  const { start: a, end: b, look, follow } = shot
  camera.position.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)
  camera.fov = shot.fov
  camera.updateProjectionMatrix()
  camera.lookAt(new Vector3(look.x + follow.x * (t - 0.5), look.y, look.z + follow.z * (t - 0.5)))
  camera.updateMatrixWorld()
  return !shot.outside
}
