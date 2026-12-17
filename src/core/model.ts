import { z } from 'zod'
export const finishes = {
  white: ['Белый матовый', '#f6f5f1'],
  black: ['Чёрный матовый', '#262629'],
  graphite: ['Графит', '#545458'],
  sand: ['Кашемир', '#d7c3af'],
  ivory: ['Слоновая кость', '#efe5d8'],
  ash: ['Светлый дуб', '#e2c6a5'],
  oak: ['Натуральный дуб', '#b48962'],
  walnut: ['Орех', '#805337'],
  wenge: ['Венге', '#48332a'],
  steel: ['Металл', '#adadae'],
  glass: ['Стекло', '#c4dedf'],
  mirror: ['Зеркало', '#ced6de'],
  gloss: ['Белый глянец', '#ffffff'],
  sage: ['Шалфей', '#a6ae9c'],
} as const
export type Finish = keyof typeof finishes
export const finishKeys = Object.keys(finishes) as Finish[]
export const wood = ['oak', 'ash', 'walnut', 'wenge']
const material = z.enum(finishKeys)
const mm = z.number().finite().min(0).max(30000)
const coord = z.number().min(-30000).max(30000)
const count = z.int().min(0).max(16)
export const sectionSchema = z.object({
  width: mm,
  shelves: z.array(mm).max(12),
  drawers: count,
  rod: z.boolean(),
  open: z.boolean(),
  kind: z.enum(['board', 'glass', 'half']),
})
export type Section = z.infer<typeof sectionSchema>
export const itemSchema = z.object({
  decor: z.boolean().default(false),
  id: z.string().min(1).max(100),
  sku: z.string().max(80),
  product: z.string().max(64).optional(),
  variant: z.string().max(64).optional(),
  asset: z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .optional(),
  slots: z.record(z.string().regex(/^\d{1,2}$/), material).optional(),
  x: coord,
  z: coord,
  y: mm,
  angle: coord,
  w: mm,
  h: mm,
  d: mm,
  t: mm,
  body: material,
  front: material,
  hardware: material,
  base: z.enum(['feet', 'plinth', 'flat']),
  handle: z.enum(['bar', 'knob', 'none']),
  mode: z.enum(['swing', 'slide', 'none']),
  doors: z
    .array(
      z.object({
        mat: material,
        mirror: z.boolean(),
        color: z
          .string()
          .regex(/^#[0-9a-f]{6}$/i)
          .optional(),
      }),
    )
    .min(1)
    .max(10),
  loft: z.boolean(),
  light: z.boolean(),
  sections: z.array(sectionSchema).min(1).max(8),
  top: z.enum(['rect', 'oval', 'soft']),
  legs: z.enum(['square', 'round', 'slab', 'center']),
  back: z.boolean(),
  pedestal: z.boolean(),
  heights: z.array(mm).max(10),
  frame: z.boolean(),
})
export type Item = z.infer<typeof itemSchema>
export const walls = ['back', 'right', 'front', 'left'] as const
export type Wall = string
export type Point = { x: number; z: number }
const idSchema = z.string().min(1).max(100)
const vertexSchema = z.object({ id: idSchema, x: coord, z: coord, locked: z.boolean().optional() })
export type Vertex = z.infer<typeof vertexSchema>
export const kinds = {
  column: 'Колонна',
  round: 'Круглая колонна',
  duct: 'Венткороб',
  pipe: 'Труба',
  radiator: 'Радиатор',
  sill: 'Подоконник',
  partition: 'Перегородка',
}
const obstacleSchema = z.object({
  id: idSchema,
  kind: z.enum(Object.keys(kinds) as (keyof typeof kinds)[]),
  x: coord,
  z: coord,
  w: mm,
  d: mm,
  h: mm,
  y: mm,
  angle: coord,
})
export type Obstacle = z.infer<typeof obstacleSchema>
export function rectangle(w: number, d: number): Vertex[] {
  return walls.map((id, i) => ({
    id,
    x: ((i === 0 || i === 3 ? -1 : 1) * w) / 2,
    z: ((i < 2 ? -1 : 1) * d) / 2,
  }))
}
export const openingSchema = z.object({
  id: idSchema,
  wall: idSchema,
  hinge: z.enum(['left', 'right']).optional(),
  swing: z.enum(['in', 'out']).optional(),
  type: z.enum(['window', 'door']),
  offset: mm,
  w: mm,
  h: mm,
  sill: mm,
})
export type Opening = z.infer<typeof openingSchema>
export const roomSchema = z.object({
  id: idSchema,
  vertices: z.array(vertexSchema).min(3).max(80),
  obstacles: z.array(obstacleSchema).max(80),
  w: mm,
  d: mm,
  h: mm,
  wall: material,
  floor: material,
  wallColor: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  floorColor: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  rug: z.boolean(),
  openings: z.array(openingSchema).max(24),
})
export type Room = z.infer<typeof roomSchema>
const percent = z.number().min(0).max(100)
const kelvin = z.number().min(2200).max(7000)
const lampSchema = z.object({
  kind: z.enum(['ceiling', 'spot', 'lamp']),
  x: coord,
  z: coord,
  y: mm,
  power: percent,
  kelvin,
  enabled: z.boolean(),
  angle: z.number().min(0).max(360),
})
export type Lamp = z.infer<typeof lampSchema>
const setupSchema = z.object({
  daylight: percent,
  contrast: percent.optional(),
  power: percent,
  kelvin,
  lamps: z.array(lampSchema).max(12),
})
export type LightSetup = z.infer<typeof setupSchema>
const outsideSchema = z.enum(['brooklyn', 'lake', 'forest', 'city', 'night'])
const lightingSchema = setupSchema.extend({
  version: z.literal(1),
  mode: z.enum(['auto', 'day', 'evening', 'manual']),
  outside: outsideSchema,
  manual: setupSchema.extend({ outside: outsideSchema }).optional(),
})
export type Lighting = z.infer<typeof lightingSchema>
export const projectSchema = z.object({
  version: z.literal(2),
  lighting: lightingSchema.optional(),
  company: z.string().max(64).optional(),
  release: z.int().nonnegative().optional(),
  name: z.string().max(100),
  room: roomSchema,
  items: z.array(itemSchema).max(150),
})
export type Project = z.infer<typeof projectSchema>
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2)
export const emptyRoom = (w = 4100, d = 4700): Room => ({
  id: uid(),
  vertices: rectangle(w, d),
  obstacles: [],
  w,
  d,
  h: 2750,
  wall: 'ivory',
  floor: 'ash',
  openings: [],
  rug: false,
})
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU')
export const rub = (n: number) =>
  Number.isNaN(n) ? 'По запросу' : !Number.isFinite(n) ? 'Расчёт…' : fmt(n) + ' ₽'

export const rad = (a: number) => (a * Math.PI) / 180
