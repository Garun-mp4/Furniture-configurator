import type { Item } from './model'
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
