import type { Finish, Item } from './model'
import { baseHeight, inner, family, isTable, isChest } from './catalog'
export type Role =
  | 'body'
  | 'shelf'
  | 'back'
  | 'drawer'
  | 'door'
  | 'handle'
  | 'rod'
  | 'leg'
  | 'glass'
  | 'light'
  | 'rail'
  | 'top'
export type Part = {
  role: Role
  mat: Finish
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  section?: number
  shape?: 'round' | 'rod' | 'oval' | 'soft'
  pivot?: number
  swing?: number
  slide?: number
  pull?: number
  color?: string
}
export function generate(o: Item) {
  const parts: Part[] = []
  if (o.asset) return parts
  const { w, h, d, t, body, hardware } = o
  function add(
    role: Role,
    mat: Finish,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    opts: Partial<Part> = {},
  ) {
    parts.push({ role, mat, x, y, z, w, h, d, ...opts })
  }
  const bottom = baseHeight(o),
    front = d / 2,
    back = -front
  const slide = o.mode === 'slide'
  const depth = d - (o.mode === 'none' ? 0 : slide ? 62 : t + 4),
    z = back + depth / 2
  const core = inner(o),
    floor = bottom + t
  function handle(
    x: number,
    y: number,
    z: number,
    size: number,
    options: Partial<Part>,
    vertical = false,
  ) {
    if (o.handle === 'none') return
    const knob = o.handle === 'knob'
    const a = knob ? 32 : vertical ? 14 : size,
      b = knob ? 32 : vertical ? size : 14
    add('handle', hardware, x, y, z + 31, a, b, knob ? 23 : 16, options)
    for (const sign of knob ? [0] : [-1, 1])
      add('rail', hardware, x + sign * (a / 2 - 9), y + sign * (b / 2 - 9), z + 13, 10, 10, 26, options)
  }
  function drawers(
    left: number,
    start: number,
    width: number,
    face: number,
    deep: number,
    heights: number[],
    section?: number,
  ) {
    const x = left + width / 2
    for (const [index, height] of heights.entries()) {
      const y = start + height / 2,
        opts = { section, pull: deep * (0.52 - index * 0.035) }
      add('drawer', o.front, x, y, face - t / 2, width - 5, height - 5, t, opts)
      add('body', body, x, start + 16, face - deep / 2 - t / 2, width - 26, 12, deep - t, opts)
      for (const a of [-1, 1])
        add(
          'body',
          body,
          x + a * (width / 2 - 19),
          y,
          face - deep / 2 - t / 2,
          12,
          height - 30,
          deep - t,
          opts,
        )
      add('body', body, x, y, face - deep + 7, width - 50, height - 28, 14, opts)
      if (o.frame) {
        for (const a of [-1, 1]) {
          add('rail', o.front, x, y + a * (height / 2 - 13), face + 3, width - 20, 10, 6, opts)
          add('rail', o.front, x + a * (width / 2 - 15), y, face + 3, 10, height - 20, 6, opts)
        }
      }
      handle(x, y, face, Math.min(width * 0.4, 215), opts)
      start += height
    }
  }
  if (isTable(o)) {
    const height = h - t
    add('top', body, 0, h - t / 2, 0, w, t, d, {
      shape: o.top === 'oval' ? 'oval' : o.top === 'soft' ? 'soft' : undefined,
    })
    const radius = o.top === 'oval' ? 0.61 : 0.84
    if (o.legs === 'center') {
      const diameter = Math.min(w, d) * 0.66
      add('leg', hardware, 0, height / 2, 0, 160, height, 160, { shape: 'round' })
      add('leg', hardware, 0, 15, 0, diameter, 30, diameter, { shape: 'round' })
    } else
      for (const i of [-1, 1]) {
        if (o.pedestal && i === 1) {
          const width = Math.min(435, w * 0.4),
            x = w / 2 - width / 2 - Math.max(55, t)
          for (const sign of [-1, 1])
            add('body', body, x + sign * (width / 2 + t / 2), height / 2, -15, t, height, d - 70)
          add('back', body, x, height / 2, back + 24, width, height, 8)
          add('body', body, x, 25, 0, width, 50, d - 100)
          drawers(x - width / 2, 54, width, d / 2 - 20, d - 115, o.heights)
        } else if (o.legs === 'slab')
          add('leg', hardware, i * ((w / 2) * radius), height / 2, 0, t, height, d * radius)
        else
          for (const j of [-1, 1])
            add(
              'leg',
              hardware,
              ((i * w) / 2) * radius,
              height / 2,
              ((j * d) / 2) * radius,
              60,
              height,
              60,
              { shape: o.legs === 'round' ? 'round' : undefined },
            )
      }
    return parts
  }
  if (bottom) {
    if (o.base === 'plinth') add('body', body, 0, bottom / 2, -8, w - 36, bottom, d - 54)
    else
      for (const i of [-1, 1])
        for (const j of [-1, 1])
          add('leg', hardware, i * (w / 2 - 48), bottom / 2, j * (d / 2 - 48), 38, bottom, 38, {
            shape: 'round',
          })
  }
  for (const i of [-1, 1])
    add('body', body, (i * (w - t)) / 2, (h + bottom) / 2, z, t, h - bottom, depth)
  for (const y of [bottom + t / 2, h - t / 2]) add('body', body, 0, y, z, w - 2 * t, t, depth)
  if (o.back) add('back', body, 0, (h + bottom) / 2, back + 4, w - 2 * t, h - bottom - t * 2, 8)
  if (isChest(o)) {
    drawers(-w / 2 + t, floor, w - t * 2, front, d - 20, o.heights)
    return parts
  }
  if (o.loft) add('shelf', body, 0, floor + core + t / 2, z + 6, w - 2 * t, t, depth - 16)
  let left = -w / 2 + t
  o.sections.forEach((s, i) => {
    const x = left + s.width / 2
    if (i) add('body', body, left - t / 2, floor + core / 2, z + 6, t, core, depth - 16, { section: i })
    for (const level of s.shelves) {
      const sd = (depth - 36) * (s.kind === 'half' ? 0.5 : 1)
      add(
        'shelf',
        s.kind === 'glass' ? 'glass' : body,
        x,
        floor + level,
        back + 12 + sd / 2,
        s.width - 2,
        s.kind === 'glass' ? 9 : t,
        sd,
        { section: i },
      )
    }
    if (s.rod)
      add('rod', 'steel', x, floor + core - 87, z, s.width, 26, 26, { shape: 'rod', section: i })
    if (o.light)
      add('light', 'white', x, floor + core - 7, back + depth - 40, s.width - 16, 12, 15, { section: i })
    drawers(left, floor, s.width, back + depth - 49, depth - 72, Array(s.drawers).fill(176), i)
    left += s.width + t
  })
  if (o.mode !== 'none' && family(o) === 'wardrobe') {
    const bySection = o.sections.some((s) => s.open)
    if (slide) for (const y of [bottom + 6, h - 6]) add('rail', 'steel', 0, y, front - 30, w, 12, 60)
    let a = -w / 2
    o.doors.forEach((door, i) => {
      const last = i === o.doors.length - 1
      const width = bySection
        ? o.sections[i].width + t + (i === 0 ? t / 2 : 0) + (last ? t / 2 : 0)
        : w / o.doors.length
      const x = a + width / 2
      a += width
      if (bySection && o.sections[i].open) return
      const sign = i % 2 === 0 && (!last || i === 0) ? 1 : -1
      const opts: Partial<Part> = slide
        ? { slide: sign * width * 0.84 }
        : { pivot: x - (sign * width) / 2, swing: -sign * 1.48 }
      const face = front - (slide ? (i % 2) * 29 : 0),
        fw = width - (slide ? -8 : 4),
        fh = h - bottom - (slide ? 32 : 6),
        y = (h + bottom) / 2
      const thickness = slide ? 22 : t
      add('door', door.mat, x, y, face - thickness / 2, fw, fh, thickness, {
        ...opts,
        color: door.color,
      })
      if (door.mirror) add('glass', 'mirror', x, y, face + 2, fw - 24, fh - 24, 4, opts)
      if (slide)
        for (const k of [-1, 1]) add('rail', 'steel', x + k * (fw / 2 - 7), y, face + 2, 14, fh, 5, opts)
      handle(
        x + sign * (width / 2 - 30),
        bottom + fh * 0.31,
        face + (door.mirror ? 4 : 0),
        Math.min(930, fh * 0.51),
        opts,
        true,
      )
    })
  }
  return parts
}
