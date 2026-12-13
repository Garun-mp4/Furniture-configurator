import { make, normalize, resizeSections } from './catalog'
import { clamp } from './model'
import { finishes, samples, type Sample } from '../rooms'

// One set of rules for the interactive landing page and the full editor.
export const trialRange = { min: 1200, max: 3000, step: 50, initial: 2100 }
export function trialWidth(value: number) {
  const { min, max, step, initial } = trialRange
  return Number.isFinite(value) && value > 0 ? clamp(Math.round(value / step) * step, min, max) : initial
}
export function trialCabinet(width: number, finish: Sample) {
  const w = trialWidth(width)
  const doorCount = w < 1600 ? 2 : w <= 2500 ? 4 : 6
  const cabinet = resizeSections(
    { ...make('swing'), w, body: finish, front: finish, loft: true, light: true },
    doorCount === 6 ? 3 : 2,
  )
  cabinet.doors = Array.from({ length: doorCount }, () => ({ mat: finish, mirror: false }))
  cabinet.sections[0] = { ...cabinet.sections[0], shelves: [], drawers: 2, rod: true }
  cabinet.sections[1] = { ...cabinet.sections[1], shelves: [0, 0, 0, 0], drawers: 1, rod: false }
  return normalize(cabinet)
}
export function trialProject(params: URLSearchParams) {
  const finish = samples.find((f) => f === params.get('finish')) ?? 'sand'
  const cabinet = trialCabinet(Number(params.get('width')), finish)
  return { name: 'Шкаф · ' + finishes[finish], items: [{ ...cabinet, z: -2350 + cabinet.d / 2 + 16 }] }
}
