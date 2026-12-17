import { make, normalize } from '../src/core/catalog'
import { emptyRoom, projectSchema } from '../src/core/model'
import { blocked, invalidRoom, problem } from '../src/core/placement'
import { lighting, preset } from '../src/core/lighting'
import { replace } from '../src/core/store'
import { openTour } from '../src/scene/presentation'
import { cameraSafe } from '../src/scene/tour'
import { DefaultLoadingManager } from 'three'

// Catalog items in millimetres. Each row is a separate composition and camera.
// Width, depth, ceiling, wall, floor, windows, eye X, focal height, furnishings.
// For a side wall the coordinate is distance from the back wall.
const rooms = [
  [
    4200,
    4300,
    2700,
    'ivory',
    'ash',
    'left',
    890,
    1170,
    [
      ['office', -450, 'oak'],
      ['library', 1000, 'graphite'],
      ['hanging', -450, 'oak'],
    ],
  ],
  [
    4800,
    4800,
    3000,
    'sage',
    'oak',
    'right',
    -1180,
    1300,
    [
      ['swing', -930, 'white'],
      ['dresser', 810, 'oak'],
      ['box', 810, 'white'],
    ],
  ],
  [
    5200,
    5200,
    2850,
    'white',
    'walnut',
    'both',
    1250,
    1030,
    [
      ['library', -1480, 'walnut'],
      ['low', 0, 'walnut'],
      ['library', 1480, 'walnut'],
      ['round', -480, 'ivory', 'island'],
    ],
  ],
  [
    3600,
    3900,
    2600,
    'sand',
    'oak',
    'none',
    -780,
    1230,
    [
      ['coupe', -410, 'ash'],
      ['tower', 990, 'wenge'],
    ],
  ],
  [
    4150,
    4800,
    2950,
    'graphite',
    'oak',
    'left',
    -1060,
    1160,
    [
      ['rack', -980, 'ash'],
      ['desk', 570, 'ash'],
      ['box', 880, 'black'],
    ],
  ],
  [
    5300,
    5200,
    2900,
    'ivory',
    'wenge',
    'right',
    1060,
    1250,
    [
      ['chest', -1200, 'sage'],
      ['swing', 530, 'ivory'],
      ['hanging', -1200, 'oak'],
      ['rack', 1580, 'oak', 'left'],
    ],
  ],
  [
    3900,
    4100,
    2750,
    'white',
    'ash',
    'both',
    -1000,
    1110,
    [
      ['library', -1330, 'oak'],
      ['office', 0, 'white'],
      ['library', 1330, 'oak'],
      ['hanging', 0, 'oak'],
    ],
  ],
  [
    4600,
    4100,
    2650,
    'ivory',
    'walnut',
    'none',
    1250,
    1280,
    [
      ['coupe', 830, 'graphite'],
      ['rack', -1070, 'walnut'],
    ],
  ],
  [
    5600,
    5400,
    3100,
    'sand',
    'ash',
    'right',
    -1440,
    1120,
    [
      ['chest', -860, 'walnut'],
      ['chest', 510, 'walnut'],
      ['hanging', -860, 'white'],
      ['tower', 1550, 'walnut'],
      ['dining', 450, 'oak', 'island'],
    ],
  ],
  [
    3550,
    3900,
    2700,
    'sage',
    'ash',
    'left',
    750,
    1000,
    [
      ['desk', -470, 'white'],
      ['tower', 790, 'ash'],
      ['hanging', -480, 'ash'],
    ],
  ],
  [
    5100,
    4800,
    2850,
    'white',
    'oak',
    'both',
    -900,
    1320,
    [
      ['coupe', -970, 'gloss'],
      ['library', 640, 'graphite'],
      ['library', 1620, 'graphite'],
    ],
  ],
  [
    4000,
    4250,
    2700,
    'ivory',
    'walnut',
    'none',
    1030,
    1040,
    [
      ['office', 370, 'oak'],
      ['library', -1020, 'oak'],
      ['box', 180, 'sage'],
    ],
  ],
  [
    5500,
    4900,
    3000,
    'graphite',
    'ash',
    'left',
    -1040,
    1250,
    [
      ['library', -1200, 'ash'],
      ['dresser', -80, 'sand'],
      ['swing', 1480, 'ash'],
      ['chest', 1530, 'sand', 'right'],
    ],
  ],
  [
    3800,
    4100,
    2600,
    'white',
    'oak',
    'right',
    910,
    1100,
    [
      ['rack', 950, 'wenge'],
      ['desk', -500, 'walnut'],
      ['hanging', -480, 'walnut'],
    ],
  ],
  [
    5700,
    5300,
    3150,
    'ivory',
    'ash',
    'both',
    1520,
    1050,
    [
      ['rack', -1470, 'sage'],
      ['dresser', -80, 'ivory'],
      ['rack', 1320, 'sage'],
      ['round', -400, 'oak', 'island'],
    ],
  ],
  [
    4400,
    4400,
    2650,
    'sand',
    'oak',
    'none',
    -1250,
    1240,
    [
      ['swing', -810, 'walnut'],
      ['swing', 1060, 'ivory'],
    ],
  ],
  [
    5000,
    4800,
    2800,
    'sage',
    'walnut',
    'right',
    -1350,
    1170,
    [
      ['library', -1580, 'white'],
      ['office', -90, 'oak'],
      ['rack', 1490, 'white'],
      ['hanging', -80, 'white'],
    ],
  ],
  [
    4100,
    4400,
    2700,
    'ivory',
    'oak',
    'left',
    1050,
    1240,
    [
      ['coupe', -670, 'walnut'],
      ['dresser', 1040, 'ivory'],
      ['box', 1080, 'walnut'],
    ],
  ],
  [
    4700,
    4500,
    2800,
    'graphite',
    'walnut',
    'none',
    1040,
    1160,
    [
      ['library', -1370, 'oak'],
      ['library', -390, 'oak'],
      ['office', 1020, 'ash'],
    ],
  ],
  [
    5800,
    5500,
    3200,
    'white',
    'oak',
    'left',
    -1550,
    1150,
    [
      ['swing', -1250, 'sage'],
      ['low', 580, 'oak'],
      ['hanging', 590, 'oak'],
      ['tower', 1680, 'oak'],
      ['dining', 650, 'ash', 'island'],
    ],
  ],
]
function interior([w, d, h, wall, floor, side, eye, y, layout], i) {
  const room = { ...emptyRoom(w, d), h, wall, floor, rug: i % 3 === 0 }
  for (const s of ['left', 'right']) {
    if (side !== s && side !== 'both') continue
    const width = i % 3 === 0 ? 1450 : 2100
    room.openings.push({
      id: s,
      wall: s,
      type: 'window',
      offset: (d - width) / 2,
      w: width,
      h: h - 1080,
      sill: 700,
    })
  }
  const items = layout.map(([sku, x, mat, where]) => {
    const o = make(sku)
    const item = normalize({
      ...o,
      body: mat,
      front: mat,
      decor: true,
      doors: o.doors.map((door) => ({ ...door, mat })),
    })
    if (where === 'island') return { ...item, x, z: -d / 2 + 2020 }
    if (where)
      return {
        ...item,
        x: (where === 'left' ? -1 : 1) * (w / 2 - item.d / 2 - 20),
        z: -d / 2 + x,
        angle: where === 'left' ? 90 : 270,
      }
    return { ...item, x, z: -d / 2 + item.d / 2 + 16 }
  })
  const project = projectSchema.parse({ name: 'Комната ' + (i + 1), version: 2, room, items })
  const start = { x: eye, y: y + 180, z: -d / 2 + Math.min(d - 400, Math.max(3000, w * 0.78)) }
  const shot = {
    start,
    end: start,
    look: { x: 0, z: -d / 2 + 540, y },
    follow: { x: 0, z: 0 },
    fov: 51,
    outside: false,
  }
  const error =
    invalidRoom(room) || items.map((o) => problem(o, project) || blocked(o, room)?.id).find(Boolean)
  if (error || !cameraSafe(project, start, start)) throw Error(project.name + ' ' + (error || 'камера'))
  return { project, shot }
}
export async function capture() {
  const cases = rooms.map(interior)
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 576
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const tick = () => new Promise((resolve) => requestAnimationFrame(resolve))
  const rows = []
  for (const { project, shot } of cases) {
    const pair = []
    for (const light of [lighting(project), preset(project, 'auto')]) {
      // Wait for new finishes (e.g. walnut) to decode before either exposure.
      let loaded = Promise.resolve()
      DefaultLoadingManager.onStart = () => {
        loaded = new Promise((resolve) => {
          DefaultLoadingManager.onLoad = resolve
        })
      }
      replace({ ...project, lighting: light }, true)
      await tick()
      await tick()
      await loaded
      await tick()
      const stage = openTour()
      try {
        stage.shots.splice(0, stage.shots.length, shot)
        stage.paint(canvas, 0)
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
        let sum = 0,
          clipped = 0,
          sq = 0
        const n = pixels.length / 4
        for (let i = 0; i < pixels.length; i += 4) {
          const y = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]
          sum += y
          sq += y * y
          if (y >= 246) clipped++
        }
        const mean = sum / n
        pair.push({
          mean,
          contrast: Math.sqrt(sq / n - mean ** 2),
          clipped: clipped / n,
          light,
          image: canvas.toDataURL('image/webp', 0.94),
        })
      } finally {
        stage.release()
      }
    }
    rows.push(pair)
  }
  return rows
}
