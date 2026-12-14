import * as T from 'three'
import { clipRoom, renderPlan, renderSketch } from './plan'
import { footprint, wallGap } from '../core/placement'
import { closest, dist } from '../core/outline'
import { get } from '../core/store'
import { axisRect, extent, edges, next } from '../core/outline'
import { type Point, fmt, rad, type Item, type Room } from '../core/model'
import { inner, baseHeight } from '../core/catalog'
type XY = [number, number]
function hull(points: XY[]) {
  const sorted = points.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  function chain(arr: XY[]) {
    const out: XY[] = []
    for (const p of arr) {
      while (out.length >= 2) {
        const a = out.at(-2)!,
          b = out.at(-1)!
        if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0])) break
        out.pop()
      }
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...chain(sorted), ...chain(sorted.reverse())]
}
export function overlay(
  canvas: HTMLCanvasElement,
  camera: T.Camera,
  r: Room,
  o: Item | undefined,
  dims: boolean,
  plan: boolean,
  bad: boolean,
  section: number,
  grid: boolean,
  opening: string,
  empty: boolean,
  dragging = false,
) {
  const c = canvas.getContext('2d')!,
    w = canvas.clientWidth,
    h = canvas.clientHeight,
    scale = canvas.width / w
  c.setTransform(scale, 0, 0, scale, 0, 0)
  c.clearRect(0, 0, w, h)
  function project(x: number, y: number, z: number): XY {
    const v = new T.Vector3(x, y, z).project(camera)
    return [((v.x + 1) * w) / 2, ((1 - v.y) * h) / 2]
  }
  function line(a: XY, b: XY) {
    c.moveTo(...a)
    c.lineTo(...b)
  }
  function dimension(a: XY, b: XY, text: string, gap: number, side = 1) {
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]),
      x = -Math.sin(angle) * side,
      y = Math.cos(angle) * side
    const p: XY = [a[0] + x * gap, a[1] + y * gap],
      q: XY = [b[0] + x * gap, b[1] + y * gap]
    c.beginPath()
    line(p, q)
    for (const v of [p, q]) line([v[0] - x * 7, v[1] - y * 7], [v[0] + x * 7, v[1] + y * 7])
    c.lineWidth = 2
    c.strokeStyle = plan ? '#475568' : 'white'
    c.shadowColor = '#36271766'
    c.shadowBlur = 3
    c.stroke()
    const small = w < 500
    c.font = '600 ' + (small ? 11 : 13) + 'px Inter Variable, sans-serif'
    const tw = c.measureText(text).width + 18,
      th = small ? 22 : 26
    const cx = T.MathUtils.clamp(
      (p[0] + q[0]) / 2 + x * (14 + (Math.abs(x) * tw) / 2),
      tw / 2 + 3,
      w - tw / 2 - 3,
    )
    const cy = T.MathUtils.clamp((p[1] + q[1]) / 2 + y * 23, th / 2 + 3, h - th / 2 - 3)
    c.beginPath()
    c.roundRect(cx - tw / 2, cy - th / 2, tw, th, 10)
    c.fillStyle = '#fffffff5'
    c.fill()
    c.shadowBlur = 0
    c.fillStyle = '#181818'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(text, cx, cy + 1)
  }
  const projectPoint = (p: Point) => project(p.x, 0, p.z)
  const sketch = get().sketch
  if (plan && sketch) {
    renderSketch(c, w, h, sketch, projectPoint)
    return
  }
  const box = extent(r.vertices)
  if (grid) {
    c.save()
    clipRoom(c, r, projectPoint)
    c.strokeStyle = '#47556855'
    c.lineWidth = 1
    c.beginPath()
    for (let i = box.left; i <= box.right; i += 250)
      line(project(i, 0, box.back), project(i, 0, box.front))
    for (let i = box.back; i <= box.front; i += 250)
      line(project(box.left, 0, i), project(box.right, 0, i))
    c.stroke()
    c.restore()
  }
  const label = (n: number) => fmt(n) + ' мм'
  if (plan) renderPlan(c, w, h, r, projectPoint, opening, dims, empty)
  if (dims && !o && !plan) {
    const wall = edges(r).find((e) => e.id === get().target?.id) ?? edges(r)[0]
    const b = projectPoint(wall.b)
    dimension(projectPoint(wall.a), b, label(wall.length), 16, -1)
    dimension(b, project(wall.b.x, r.h, wall.b.z), label(r.h), 18)
    if (axisRect(r))
      dimension(
        projectPoint(wall.a),
        projectPoint(next(edges(r), wall.i - 1).a),
        label(next(edges(r), wall.i - 1).length),
        16,
      )
  }
  if (!o) return
  const angle = rad(o.angle),
    cs = Math.cos(angle),
    sn = Math.sin(angle)
  const pos = (x: number, y: number, z: number) =>
    project(o.x + x * cs + z * sn, o.y + y, o.z - x * sn + z * cs)
  const a = o.w / 2,
    b = o.d / 2
  const corners = [-a, a].flatMap((x) => [0, o.h].flatMap((y) => [-b, b].map((z) => pos(x, y, z))))
  const poly = hull(corners)
  c.beginPath()
  poly.forEach((p) => c.lineTo(...p))
  c.closePath()
  c.strokeStyle = 'white'
  c.lineWidth = 4
  c.stroke()
  c.strokeStyle = bad ? '#d3351d' : '#006fff'
  c.lineWidth = 2.4
  c.stroke()
  if (dragging) {
    const corners = footprint(o)
    const walls = edges(r)
      .map((e) => ({ e, d: wallGap(o, e) }))
      .sort((a, b) => a.d - b.d)
    for (const { e, d } of walls.slice(0, 2)) {
      if (d < 5) continue
      const a = corners.reduce((a, b) => (dist(a, closest(e, a)) < dist(b, closest(e, b)) ? a : b))
      const b = closest(e, a)
      dimension(projectPoint(a), projectPoint(b), label(dist(a, b)), 0)
    }
    return
  }
  if (!dims) return
  const s = o.sections[section]
  const left = s ? -a + o.t + o.sections.slice(0, section).reduce((a, v) => a + v.width + o.t, 0) : -a
  const right = s ? left + s.width : a
  const bottom = s ? baseHeight(o) + o.t : 0,
    top = s ? bottom + inner(o) : o.h
  const pad = w < 500 ? 10 : 17
  if (plan) {
    dimension(pos(left, top, -b), pos(right, top, -b), label(right - left), pad, -1)
    dimension(pos(right, top, -b), pos(right, top, b), label(o.d), pad, -1)
  } else {
    const local = (camera.position.x - o.x) * cs - (camera.position.z - o.z) * sn
    const face = (camera.position.z - o.z) * cs + (camera.position.x - o.x) * sn > 0 ? b : -b
    const sign = local > 0 ? 1 : -1,
      end = sign > 0 ? right : left
    dimension(pos(left, top, face), pos(right, top, face), label(right - left), pad, -Math.sign(face))
    const edge = hull(corners).sort((a, b) => sign * (b[0] - a[0]))[0]
    const z = Math.abs(pos(end, top, b)[0] - edge[0]) < Math.abs(pos(end, top, -b)[0] - edge[0]) ? b : -b
    dimension(pos(end, top, z), pos(end, bottom, z), label(top - bottom), pad, -sign * Math.sign(face))
    if (w > 410) dimension(pos(end, 0, b), pos(end, 0, -b), label(o.d), pad, sign)
  }
}
