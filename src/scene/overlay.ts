import * as T from 'three'
import { fmt, rad, type Item, type Room } from '../core/model'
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
  if (plan) {
    const a = r.w / 2,
      b = r.d / 2
    c.strokeStyle = '#a5a5aa'
    c.lineWidth = 14
    c.beginPath()
    const start = project(-a, 0, -b),
      end = project(a, 0, b)
    c.rect(...start, end[0] - start[0], end[1] - start[1])
    c.stroke()
    for (const op of r.openings) {
      const f = (t: number) =>
        op.wall === 'back'
          ? project(t - a, 0, -b)
          : op.wall === 'front'
            ? project(a - t, 0, b)
            : op.wall === 'left'
              ? project(-a, 0, b - t)
              : project(a, 0, t - b)
      const startOp = f(op.offset),
        endOp = f(op.offset + op.w)
      c.strokeStyle = op.id === opening ? '#06c' : op.type === 'door' ? '#ececf0' : '#6696c4'
      c.lineWidth = 15
      c.beginPath()
      line(startOp, endOp)
      c.stroke()
      c.strokeStyle = 'white'
      c.lineWidth = 10
      c.stroke()
      if (op.type === 'door') {
        const a = startOp,
          b = endOp,
          dx = b[0] - a[0],
          dy = b[1] - a[1],
          t = Math.atan2(dy, dx)
        c.beginPath()
        line(b, [b[0] - dy, b[1] + dx])
        c.lineWidth = 1.5
        c.strokeStyle = '#777'
        c.stroke()
        c.beginPath()
        c.arc(...b, Math.hypot(dx, dy), t + Math.PI / 2, t + Math.PI)
        c.setLineDash([5, 4])
        c.stroke()
        c.setLineDash([])
      }
    }
  }
  if (plan && empty) {
    c.textAlign = 'center'
    c.font = '600 24px Inter Variable'
    c.fillStyle = '#222'
    c.fillText(((r.w * r.d) / 1e6).toLocaleString('ru-RU') + ' м²', ...project(0, 0, 0))
  }
  if (grid) {
    c.strokeStyle = '#47556855'
    c.lineWidth = 1
    c.beginPath()
    for (let i = -r.w / 2; i <= r.w / 2; i += 250) line(project(i, 0, -r.d / 2), project(i, 0, r.d / 2))
    for (let i = -r.d / 2; i <= r.d / 2; i += 250) line(project(-r.w / 2, 0, i), project(r.w / 2, 0, i))
    c.stroke()
  }
  const label = (n: number) => fmt(n) + ' мм'
  if (dims && (!o || plan)) {
    const a = project(-r.w / 2, 0, -r.d / 2),
      b = project(r.w / 2, 0, -r.d / 2)
    dimension(a, b, label(r.w), plan ? 28 : 16, -1)
    dimension(a, project(-r.w / 2, 0, r.d / 2), label(r.d), plan ? 28 : 16)
    if (!plan) dimension(b, project(r.w / 2, r.h, -r.d / 2), label(r.h), 18)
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
