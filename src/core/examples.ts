import { make, normalize, resizeSections } from './catalog'
import { emptyRoom, uid, type Item, type Project } from './model'
import { trialProject } from './trial'
import { rooms, samples, finishes } from '../rooms'

// The photos are illustrations. Each example uses editable catalog items in millimetres.
export function example(params: URLSearchParams): Project | undefined {
  const scene = rooms.find((r) => r.id === params.get('room'))
  if (params.has('model') || (!scene && params.get('room') !== 'cabinet')) return
  const room = {
    ...emptyRoom(4100, 4700),
    rug: true,
    openings: [
      { id: uid(), wall: 'right', type: 'window' as const, offset: 1050, w: 2150, h: 2050, sill: 430 },
      { id: uid(), wall: 'left', type: 'door' as const, offset: 420, w: 900, h: 2200, sill: 0 },
    ],
  }
  if (!scene) return { version: 2, room, ...trialProject(params) }
  const mat = samples.find((f) => f === params.get('finish')) ?? scene.finish
  const atWall = (sku: string, x: number, fields: Partial<Item> = {}) => {
    const base = make(sku)
    const item = {
      ...base,
      x,
      body: mat,
      front: mat,
      hardware: sku === 'desk' ? mat : base.hardware,
      ...fields,
    }
    item.z = -2350 + item.d / 2 + 16
    item.doors = item.doors.map((door) => ({ ...door, mat }))
    return normalize(item)
  }
  const cabinet = (w: number, x: number) => {
    const living = scene.id === 'living'
    const o = resizeSections(atWall('swing', x, { w, h: 2530 }), living ? 2 : 4)
    if (living) {
      // The four leaves in the film open in pairs onto two full-width bays.
      o.loft = true
      o.light = true
      o.sections[0] = { ...o.sections[0], shelves: [], rod: true, drawers: 2 }
      o.sections[1] = { ...o.sections[1], shelves: [0, 0, 0], rod: false, drawers: 2 }
    }
    o.doors = Array.from({ length: 4 }, () => ({ mat, mirror: false }))
    return normalize(o)
  }
  const items =
    scene.id === 'living'
      ? [
          cabinet(1720, -895),
          atWall('chest', 875, {
            w: 1800,
            h: 565,
            d: 475,
            base: 'flat',
            handle: 'none',
            heights: [0, 0],
          }),
          atWall('hanging', 875, { w: 1800, h: 610, d: 385, y: 590, decor: true, back: true }),
          atWall('hanging', 875, { w: 1800, h: 620, d: 385, y: 1530, back: true }),
          atWall('hanging', 875, { w: 1800, h: 380, d: 385, y: 2150, back: true }),
        ]
      : scene.id === 'sleep'
        ? [cabinet(2600, -530), atWall('library', 1310, { w: 1050, h: 2530, d: 550, base: 'flat' })]
        : [
            atWall('desk', 0, { w: 1750, d: 720, decor: true }),
            atWall('library', -1370, { h: 2310, base: 'flat' }),
            atWall('library', 1370, { h: 2310, base: 'flat' }),
            atWall('hanging', 0, { y: 1360, w: 1730, h: 310, decor: true }),
            atWall('hanging', 0, { y: 1990, w: 1730, h: 320 }),
          ]
  return {
    version: 2,
    name: scene.title + ' · ' + finishes[mat],
    items,
    room,
  }
}
