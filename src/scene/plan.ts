import type { Point, Room } from '../core/model'
import { doorSwing } from '../core/door'
import { fmt } from '../core/model'
import {
  at,
  degrees,
  diff,
  dist,
  edge,
  edges,
  extent,
  gap,
  inside,
  segment,
  sqm,
  wrap,
} from '../core/outline'
import { blocks, footprint, hitBody } from '../core/placement'
import { get, type Sketch } from '../core/store'
import { sketchPreview } from '../core/sketch'

type XY = [number, number]
type Project = (p: Point) => XY
type C = CanvasRenderingContext2D
const blue = '#0066cc',
  red = '#bb2638',
  ink = '#30333a'
type Label = { x: number; y: number; width: number; id: string }
let hitLabels: Label[] = []
export function pickPlan(r: Room, p: Point, px: number, screen: XY) {
  const label = hitLabels.find(
    (l) => Math.abs(l.x - screen[0]) < l.width / 2 && Math.abs(l.y - screen[1]) < 15,
  )
  if (label) return { kind: 'wall' as const, id: label.id, input: true }
  const corner = r.vertices.find((v) => dist(v, p) < 15 * px)
  if (corner) return { kind: 'corner' as const, id: corner.id }
  const body = r.obstacles.find((v) => hitBody(v, p) || dist(v, p) < 10 * px)
  if (body) return { kind: 'obstacle' as const, id: body.id }
  const wall = edges(r).find((e) => gap(e, p) < 11 * px)
  if (wall) return { kind: 'wall' as const, id: wall.id }
}
function path(c: C, vertices: Point[], project: Project, close = true) {
  c.beginPath()
  vertices.forEach((v) => c.lineTo(...project(v)))
  if (close) c.closePath()
}
function line(c: C, a: XY, b: XY, color: string, size: number) {
  c.beginPath()
  c.moveTo(...a)
  c.lineTo(...b)
  c.strokeStyle = color
  c.lineWidth = size
  c.stroke()
}
function node(c: C, p: XY, selected = false, r = 6, color = blue) {
  c.beginPath()
  c.arc(...p, r, 0, Math.PI * 2)
  c.fillStyle = selected ? color : '#fff'
  c.fill()
  c.lineWidth = 2
  c.strokeStyle = selected ? 'white' : color
  c.stroke()
}
function pill(c: C, text: string, x: number, y: number, active = false, color = blue) {
  c.font = '600 12px Inter Variable, sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const width = c.measureText(text).width + 18
  c.beginPath()
  c.roundRect(x - width / 2, y - 13, width, 26, 10)
  c.fillStyle = active ? color : '#fffffff5'
  c.fill()
  c.strokeStyle = active ? color : '#d7dbe3'
  c.lineWidth = 1
  c.stroke()
  c.fillStyle = active ? 'white' : ink
  c.fillText(text, x, y + 0.5)
  return width
}
export function clipRoom(c: C, r: Room, project: Project) {
  path(c, r.vertices, project)
  c.clip()
}
export function renderPlan(
  c: C,
  w: number,
  h: number,
  r: Room,
  project: Project,
  opening: string,
  dims: boolean,
  empty: boolean,
  exporting = false,
) {
  const s = get(),
    editing = !exporting && s.panel === 'Комната' && !s.id,
    target = editing ? s.target : undefined
  const labels: Label[] = []
  if (!exporting) hitLabels = labels
  c.save()
  const box = extent(r.vertices),
    list = edges(r)
  const scale = dist2D(project(list[0].a), project(list[0].b)) / list[0].length
  c.lineJoin = 'round'
  path(c, r.vertices, project)
  c.lineWidth = editing ? 10 : 12
  c.strokeStyle = '#888c96'
  c.stroke()
  const selected = target?.kind === 'wall' ? edge(r, target.id) : undefined
  if (selected) line(c, project(selected.a), project(selected.b), blue, 11)
  for (const op of r.openings) {
    const e = edge(r, op.wall)!
    const a = project(at(e, op.offset)),
      b = project(at(e, op.offset + op.w)),
      door = op.type === 'door'
    const warning = [...r.obstacles, ...s.p.items].some((o) => blocks(o, op, r))
    line(c, a, b, warning ? '#dc6624' : op.id === opening ? blue : door ? '#ececf0' : '#72a2ca', 14)
    line(c, a, b, '#fff', 8)
    if (door) {
      const swing = doorSwing(op, e),
        pivot = project(swing.pivot),
        tip = project(swing.tip)
      const active = op.id === opening
      const color = warning ? '#cc5712' : active ? blue : '#565b65'
      c.beginPath()
      c.moveTo(...pivot)
      c.arc(...pivot, op.w * scale, swing.start, swing.start + swing.sweep, swing.sweep < 0)
      c.closePath()
      c.fillStyle = color + (active ? '22' : '0e')
      c.fill()
      line(c, pivot, tip, color, active ? 3 : 2)
      c.beginPath()
      c.arc(...pivot, op.w * scale, swing.start, swing.start + swing.sweep, swing.sweep < 0)
      c.lineWidth = 1.5
      c.setLineDash([5, 4])
      c.stroke()
      c.setLineDash([])
    }
  }
  for (const a of r.obstacles) {
    const active = a.id === target?.id
    if (a.kind === 'pipe' || a.kind === 'round') {
      c.beginPath()
      c.arc(...project(a), Math.max(4, (a.w * scale) / 2), 0, Math.PI * 2)
    } else path(c, footprint(a), project)
    c.fillStyle = active ? '#c3dfff' : '#c6c8cf'
    c.fill()
    c.strokeStyle = active ? blue : '#666976'
    c.lineWidth = 2
    c.stroke()
    if (active) node(c, project(a), true, 5)
  }
  if (empty && !r.obstacles.length && inside(box, r) && list.every((e) => gap(e, box) * scale > 60)) {
    c.fillStyle = ink
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = '600 ' + (w < 500 ? 16 : 23) + 'px Inter Variable'
    c.fillText(sqm(r), ...project(box))
  }
  if (editing) {
    for (const a of r.vertices)
      node(c, project(a), a.id === target?.id && target.kind === 'corner', w < 500 ? 7 : 5)
  }
  if (dims) {
    for (const e of [...list].sort((a, b) => Number(b === selected) - Number(a === selected))) {
      const [mx, my] = project(at(e, e.length / 2)),
        active = e === selected
      const gapX = 24 + Math.abs(e.n.x) * (w < 500 ? 11 : 21)
      const inward = r.openings.some(
        (o) =>
          o.wall === e.id &&
          o.type === 'door' &&
          o.swing === 'out' &&
          Math.abs(e.length / 2 - o.offset - o.w / 2) * scale < (o.w * scale) / 2 + 40,
      )
      const side = inward ? 1 : -1
      const x = Math.min(w - 39, Math.max(39, mx + side * e.n.x * gapX)),
        y = Math.max(15, Math.min(h - 15, my + side * e.n.z * 26))
      if (
        !active &&
        (e.length * scale < 40 ||
          mx < 0 ||
          my < 0 ||
          mx > w ||
          my > h ||
          labels.some((l) => Math.abs(l.x - x) < 74 && Math.abs(l.y - y) < 30))
      )
        continue
      const width = pill(
        c,
        (e.locked ? '◆ ' : '') + fmt(e.length) + (w < 500 ? '' : ' мм'),
        x,
        y,
        active,
      )
      labels.push({ x, y, width, id: e.id })
    }
  }
  c.restore()
}
const dist2D = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])
export function renderSketch(c: C, w: number, h: number, s: Sketch, project: Project) {
  c.save()
  c.fillStyle = '#f0f2f6'
  c.fillRect(0, 0, w, h)
  const [x0, y0] = project({ x: 0, z: 0 })
  let step = Math.abs(project({ x: 250, z: 0 })[0] - x0)
  while (step < 12 && step > 0) step *= 2
  if (step > 0) {
    for (let x = x0 % step; x < w; x += step) line(c, [x, 0], [x, h], '#dee2ea', 1)
    for (let y = y0 % step; y < h; y += step) line(c, [0, y], [w, y], '#dee2ea', 1)
  }
  const { points: pts, end: q, issue, closing } = sketchPreview(s)
  const last = pts.at(-1),
    color = issue ? red : blue
  if (pts.length > 1) {
    path(c, pts, project, false)
    c.fillStyle = '#0874ec12'
    c.fill()
    c.strokeStyle = '#4d5361'
    c.lineWidth = 6
    c.lineJoin = 'round'
    c.stroke()
    for (const i of issue?.walls ?? [])
      if (i < pts.length - 1) line(c, project(pts[i]), project(pts[i + 1]), red, 7)
  }
  if (last && q) {
    const end = project(q),
      start = project(last)
    c.setLineDash([5, 4])
    if (pts.some((v) => Math.abs(v.z - q.z) < 0.1)) line(c, [0, end[1]], [w, end[1]], '#0071e387', 1)
    if (pts.some((v) => Math.abs(v.x - q.x) < 0.1)) line(c, [end[0], 0], [end[0], h], '#0071e387', 1)
    line(c, start, end, color, issue ? 4 : 3)
    c.setLineDash([])
    const angle = wrap(degrees(diff(q, last)))
    pill(
      c,
      (issue ? '№' + pts.length + ' · ' : '') + fmt(dist(q, last)) + ' мм · ' + Math.round(angle) + '°',
      (end[0] + start[0]) / 2,
      (end[1] + start[1]) / 2 - 21,
      true,
      color,
    )
    node(c, end, true, 6, color)
  }
  const candidate = issue && last && q ? segment(last, q) : undefined
  pts.forEach((v, i) => {
    const a = project(v)
    node(c, a, i === 0, i === 0 ? 9 : 5, i === 0 && closing ? color : blue)
    if (i) {
      const b = project(pts[i - 1])
      const conflict = issue?.walls.includes(i - 1)
      if (dist2D(a, b) > 70) {
        // Keep the crossing visible even if it falls in the middle of the dimension label.
        const t =
          conflict && candidate ? (gap(candidate, v) > gap(candidate, pts[i - 1]) ? 0.75 : 0.25) : 0.5
        pill(
          c,
          conflict ? '№' + i : fmt(dist(v, pts[i - 1])),
          b[0] + t * (a[0] - b[0]),
          b[1] + t * (a[1] - b[1]),
          conflict,
          red,
        )
      }
    }
  })
  c.restore()
}
