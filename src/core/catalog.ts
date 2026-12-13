import { clamp, emptyRoom, uid, type Item, type Section, type Project } from './model'
export const groups = {
  wardrobe: 'Шкафы',
  chest: 'Комоды',
  desk: 'Столы',
  rack: 'Стеллажи',
  night: 'Тумбы',
  dining: 'Обеденные',
  wall: 'Настенные полки',
  shelf: 'Напольные полки',
}
export type Family = keyof typeof groups
type Entry = {
  name: string
  family: Family
  w: number
  h: number
  d: number
  fixed?: boolean
  options?: Partial<Item>
  n?: number
}
export const catalog: Record<string, Entry> = {
  swing: { name: 'Шкаф распашной', family: 'wardrobe', w: 1800, h: 2400, d: 600, n: 3 },
  coupe: {
    name: 'Шкаф-купе',
    family: 'wardrobe',
    w: 2100,
    h: 2300,
    d: 670,
    n: 3,
    options: { mode: 'slide', front: 'ivory', body: 'ash', handle: 'none' },
  },
  dresser: {
    name: 'Комод',
    family: 'chest',
    w: 1100,
    h: 875,
    d: 450,
    fixed: true,
    options: { heights: [0, 0, 0], body: 'ash', front: 'ash', handle: 'none' },
  },
  desk: {
    name: 'Письменный стол',
    family: 'desk',
    w: 1400,
    h: 750,
    d: 600,
    options: { t: 36, legs: 'slab', body: 'ash', hardware: 'ash', heights: [0, 0, 0] },
  },
  rack: {
    name: 'Стеллаж',
    family: 'rack',
    w: 1200,
    h: 1600,
    d: 370,
    n: 3,
    options: { back: false, base: 'flat', body: 'ash', t: 28 },
  },
  chest: {
    name: 'Комод с ящиками',
    family: 'chest',
    w: 1250,
    h: 900,
    d: 510,
    options: { heights: [0, 0, 0], body: 'walnut', front: 'sand', base: 'feet' },
  },
  bedside: {
    name: 'Тумба прикроватная',
    family: 'night',
    w: 530,
    h: 550,
    d: 430,
    options: { heights: [0, 0], body: 'oak', front: 'ivory', base: 'feet', handle: 'knob' },
  },
  cube: {
    name: 'Тумба «Куб»',
    family: 'night',
    w: 460,
    h: 420,
    d: 420,
    fixed: true,
    options: { heights: [0], body: 'walnut', front: 'walnut', base: 'flat', handle: 'none' },
  },
  office: {
    name: 'Стол с тумбой',
    family: 'desk',
    w: 1600,
    h: 745,
    d: 720,
    options: { pedestal: true, t: 32, heights: [0, 0, 0], front: 'graphite', body: 'oak' },
  },
  dining: {
    name: 'Обеденный стол',
    family: 'dining',
    w: 1800,
    h: 770,
    d: 920,
    options: { body: 'oak', legs: 'round', t: 44, hardware: 'walnut', heights: [0, 0] },
  },
  round: {
    name: 'Стол «Орбита»',
    family: 'dining',
    w: 1150,
    d: 1150,
    h: 745,
    fixed: true,
    options: { top: 'oval', legs: 'center', body: 'ivory', hardware: 'graphite', t: 32 },
  },
  library: {
    name: 'Книжный стеллаж',
    family: 'rack',
    w: 900,
    h: 2020,
    d: 335,
    n: 2,
    options: { body: 'walnut', back: true, base: 'feet' },
  },
  hanging: {
    name: 'Полка настенная',
    family: 'wall',
    w: 1160,
    h: 340,
    d: 260,
    n: 2,
    options: { body: 'oak', back: false },
  },
  box: {
    name: 'Полка «Рамка»',
    family: 'wall',
    w: 650,
    h: 600,
    d: 240,
    fixed: true,
    options: { body: 'graphite', back: false },
  },
  low: {
    name: 'Полка напольная',
    family: 'shelf',
    w: 1450,
    h: 540,
    d: 360,
    n: 3,
    options: { body: 'white', base: 'feet', back: false },
  },
  tower: {
    name: 'Полка «Башня»',
    family: 'shelf',
    w: 455,
    h: 1340,
    d: 350,
    fixed: true,
    options: { body: 'oak', base: 'flat', back: true },
  },
}
export const limits: Record<Family, number[]> = {
  wardrobe: [600, 4200, 1400, 3000, 350, 950],
  chest: [450, 2000, 450, 1500, 300, 800],
  night: [320, 850, 320, 900, 260, 650],
  desk: [800, 2600, 620, 1100, 450, 1100],
  dining: [850, 3000, 620, 1100, 650, 1600],
  rack: [380, 3200, 600, 2800, 225, 700],
  wall: [350, 2100, 180, 1100, 150, 470],
  shelf: [400, 2400, 330, 1600, 200, 600],
}
export const family = (o: Item) => catalog[o.sku].family
export const isTable = (o: Item) => ['desk', 'dining'].includes(family(o))
export const isChest = (o: Item) => ['chest', 'night'].includes(family(o))
export const isRack = (o: Item) => ['rack', 'shelf', 'wall'].includes(family(o))
export const baseHeight = (o: Item) => (o.base === 'feet' ? 108 : o.base === 'plinth' ? 62 : 0)
export const inner = (o: Item) => o.h - baseHeight(o) - 2 * o.t - (o.loft ? 320 + o.t : 0)
export const minSpan = 230
export const capacity = (o: Item) => Math.min(8, Math.floor((o.w - o.t) / (minSpan + o.t)))
export function section(i: number): Section {
  return {
    width: 0,
    shelves: i % 2 ? [] : [0, 0, 0],
    drawers: i === 0 ? 2 : 0,
    rod: i % 2 === 1,
    kind: 'board',
    open: false,
  }
}
export const doorRange = (o: Item) =>
  o.mode === 'slide'
    ? [Math.max(2, Math.ceil(o.w / 1350)), Math.min(8, Math.floor(o.w / 300))]
    : [Math.ceil(o.w / 950), Math.min(10, Math.floor(o.w / 230))]
export function resizeSections(o: Item, n: number) {
  const sections = Array.from({ length: clamp(n, 1, capacity(o)) }, (_, i) => ({
    ...(o.sections[i] ?? (isRack(o) ? { ...section(0), drawers: 0, shelves: [0, 0] } : section(i))),
    width: 0,
  }))
  return { ...o, sections }
}
export const doorsFor = (o: Item, n: number) =>
  Array.from({ length: n }, (_, i) => o.doors[i] ?? { mat: o.front, mirror: false })
export function distribute(values: number[], size: number, min: number) {
  const total = values.reduce((s, n) => s + Math.max(0, n - min), 0)
  return values.map(
    (n) =>
      min + (size - min * values.length) * (total ? Math.max(0, n - min) / total : 1 / values.length),
  )
}
export function resizeOne(widths: number[], idx: number, size: number, min: number) {
  if (widths.length < 2) return widths
  const sum = widths.reduce((a, b) => a + b, 0)
  const w = clamp(size, min, sum - min * (widths.length - 1))
  const others = distribute(
    widths.filter((_, i) => i !== idx),
    sum - w,
    min,
  )
  others.splice(idx, 0, w)
  return others
}
export function shelfSpace(o: Item, s: Section) {
  const start = s.drawers * 176,
    end = inner(o) - (s.rod ? 400 : 0)
  return { start, end, max: Math.min(12, Math.max(0, Math.floor((end - start) / 100) - 1)) }
}
export function drawerLimit(o: Item) {
  return Math.min(7, Math.floor((o.h - baseHeight(o) - o.t * 2) / 100))
}
export function normalize(raw: Item): Item {
  const [w, W, h, H, d, D] = limits[family(raw)]
  const o = {
    ...raw,
    w: clamp(raw.w, w, W),
    h: clamp(raw.h, h, H),
    d: clamp(raw.d, d, D),
    t: clamp(raw.t, 16, isTable(raw) ? 60 : 30),
    angle: ((raw.angle % 360) + 360) % 360,
    y: family(raw) === 'wall' ? raw.y : 0,
  }
  const wardrobe = family(o) === 'wardrobe'
  if (!wardrobe) {
    o.mode = 'none'
    o.loft = false
    o.light = false
  }
  if (family(o) === 'wall') o.base = 'flat'
  if (isRack(o) && o.h < 430) o.base = 'flat'
  const n = Math.min(capacity(o), o.sections.length)
  const widths = distribute(
    o.sections.slice(0, n).map((s) => s.width),
    o.w - (n + 1) * o.t,
    minSpan,
  )
  o.sections = o.sections.slice(0, n).map((sec, i) => {
    const s = {
      ...sec,
      width: widths[i],
      open: wardrobe && o.mode === 'swing' && sec.open,
      rod: wardrobe && sec.rod,
      drawers: wardrobe
        ? clamp(sec.drawers, 0, Math.min(6, Math.floor((inner(o) - (sec.rod ? 400 : 0) - 100) / 176)))
        : 0,
    }
    const { start, end, max } = shelfSpace(o, s),
      count = Math.min(max, s.shelves.length)
    s.shelves = s.shelves
      .slice(0, count)
      .map((v, j, arr) =>
        arr[0] === 0
          ? start + ((end - start) * (j + 1)) / (count + 1)
          : clamp(v, start + (j + 1) * 100, end - 100 * (count - j)),
      )
    for (let j = 1; j < count; j++) s.shelves[j] = Math.max(s.shelves[j], s.shelves[j - 1] + 100)
    return s
  })
  const [low, high] = doorRange(o)
  o.doors = doorsFor(o, o.sections.some((s) => s.open) ? n : clamp(raw.doors.length, low, high))
  const count = isTable(o) ? Math.min(3, o.heights.length) : Math.min(drawerLimit(o), o.heights.length)
  o.heights = distribute(
    o.heights.slice(0, count),
    isTable(o) ? o.h - o.t - 86 : o.h - baseHeight(o) - 2 * o.t,
    88,
  )
  return o
}
export function make(sku: string): Item {
  const e = catalog[sku]
  const o: Item = {
    decor: false,
    id: uid(),
    sku,
    x: 0,
    z: 0,
    y: e.family === 'wall' ? 1450 : 0,
    angle: 0,
    w: e.w,
    h: e.h,
    d: e.d,
    t: 18,
    body: 'sand',
    front: 'sand',
    hardware: 'black',
    base: 'plinth',
    handle: 'bar',
    mode: 'swing',
    loft: false,
    light: false,
    sections: [],
    doors: [],
    top: 'rect',
    legs: 'square',
    back: true,
    pedestal: false,
    heights: [],
    frame: false,
    ...e.options,
  }
  o.doors = doorsFor(o, e.n || 1)
  const result = resizeSections(o, e.n || 1)
  if (isRack(o))
    result.sections.forEach(
      (s) =>
        (s.shelves = Array(
          e.family === 'wall' ? 0 : e.family === 'shelf' && e.n ? 1 : sku === 'library' ? 5 : 2,
        ).fill(0)),
    )
  return normalize(result)
}
export function demo(): Project {
  return {
    version: 1,
    name: 'Мой проект',
    room: {
      ...emptyRoom(),
      rug: true,
      openings: [
        { id: uid(), wall: 'left', type: 'window', offset: 2140, w: 2000, h: 1700, sill: 700 },
        { id: uid(), wall: 'right', type: 'door', offset: 1080, w: 900, h: 2200, sill: 0 },
      ],
    },
    items: [
      { ...make('swing'), x: -120, z: -2034, w: 1660 },
      { ...make('desk'), x: -1720, z: -1030, angle: 90 },
      { ...make('dresser'), x: 1380, z: -2109 },
      { ...make('hanging'), x: 1370, z: -2204, y: 1730, h: 180, w: 1100 },
    ].map((o) => normalize({ ...o, decor: o.sku !== 'swing' })),
  }
}
