import type { Opening, Point } from './model'
import { at, diff, dist, dot, eps, gap, next, segment, type Edge } from './outline'

// Left/right are seen from inside the room, facing the wall.
// On the plan, positive angles turn clockwise. Three.js uses the opposite sign around Y.
export function doorSwing(o: Opening, e: Edge) {
  const left = o.hinge === 'left',
    sign = left ? 1 : -1,
    side = o.swing === 'out' ? -1 : 1
  const t = o.offset + (left ? 0 : o.w)
  const pivot = at(e, t),
    tip = at(e, t, side * o.w)
  const start = Math.atan2(e.u.z, e.u.x) + (left ? 0 : Math.PI)
  const sweep = (side * sign * Math.PI) / 2
  return { pivot, tip, start, sweep, sign, side }
}

// In hinge coordinates the swept region is a quarter disk. Clip a rotated
// footprint to its quadrant before computing the distance to the hinge.
export function hitsSwing(o: Opening, e: Edge, points: Point[], radius = 0) {
  const { pivot, sign, side } = doorSwing(o, e)
  let poly = points.map((p) => {
    const q = diff(p, pivot)
    return { x: dot(q, e.u) * sign, z: dot(q, e.n) * side }
  })
  if (radius) {
    const center = poly[0]
    const x = Math.max(0, center.x),
      z = Math.max(0, center.z)
    const k = Math.min(1, o.w / (Math.hypot(x, z) || 1))
    return dist(center, { x: x * k, z: z * k }) < radius - eps
  }
  for (const axis of ['x', 'z'] as const) {
    const clipped: Point[] = []
    poly.forEach((a, i) => {
      const b = next(poly, i + 1)
      if (a[axis] >= eps) clipped.push(a)
      if (a[axis] >= eps !== b[axis] >= eps) {
        const k = (eps - a[axis]) / (b[axis] - a[axis])
        clipped.push({ x: a.x + k * (b.x - a.x), z: a.z + k * (b.z - a.z) })
      }
    })
    poly = clipped
  }
  return poly.some((a, i) => gap(segment(a, next(poly, i + 1)), { x: 0, z: 0 }) < o.w - eps)
}
