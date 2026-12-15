import type { ModelMeta } from './schema'

export type Vec3 = [number, number, number]
export type Calibration = Pick<ModelMeta, 'rot' | 'scale' | 'offset' | 'wall' | 'height'>
export const limits = {
  glb: 16,
  image: 10,
  video: 30,
  triangles: 120000,
  vertices: 240000,
  parts: 160,
  slots: 32,
  texture: 2048,
  pixels: 8388608,
  webTexture: 1024,
  webPixels: 4194304,
  imagePixels: 20000000,
  duration: 60,
  timeout: 60000,
}
export const MiB = 1024 * 1024
export const identity: Calibration = { rot: [0, 0, 0], scale: 1, offset: 0, wall: false, height: 0 }

// Clockwise turns follow the same X, then Y, then Z order as the Three.js camera tool.
export function rotate([x, y, z]: Vec3, turns: Vec3): Vec3 {
  for (let i = 0; i < turns[0]; i++) [y, z] = [-z, y]
  for (let i = 0; i < turns[1]; i++) [x, z] = [z, -x]
  for (let i = 0; i < turns[2]; i++) [x, y] = [-y, x]
  return [x, y, z]
}
export function geometry(bounds: ModelMeta['bounds'], c: Calibration) {
  const a = rotate([bounds[0], bounds[1], bounds[2]], c.rot)
  const b = rotate([bounds[3], bounds[4], bounds[5]], c.rot)
  const factor = 1000 * c.scale
  const translation: Vec3 = [
    (-(a[0] + b[0]) / 2) * factor,
    -Math.min(a[1], b[1]) * factor - c.offset,
    (-(a[2] + b[2]) / 2) * factor,
  ]
  const exact = a.map((v, i) => Math.abs(v - b[i]) * factor) as Vec3
  const size = exact.map((v, i) => Math.round(v) - (i === 1 ? c.offset : 0)) as Vec3
  return { translation, size, factor, exact }
}
export function calibrationError(meta: ModelMeta, c: Calibration) {
  const { size } = geometry(meta.bounds, c)
  if (!Number.isFinite(c.scale) || c.scale < 0.0001 || c.scale > 10000)
    return 'Проверьте единицы. Допустим масштаб от 0,0001 до 10 000.'
  if (size.some((n) => n < 5 || n > 12000) || size[1] + c.height > 5500)
    return 'Размер по каждой оси от 5 до 12 000 мм. Верхняя отметка не выше 5 500 мм.'
  if (c.offset < 0 || c.offset > Math.min(50, size[1] / 4) || (c.wall && c.offset))
    return 'Заглубление опоры допускается для пола до 50 мм и не более 20% высоты изделия.'
  if (c.wall ? c.height <= 0 : c.height !== 0)
    return 'Укажите высоту от пола до нижнего края настенной модели.'
  return ''
}
export function calibrated(meta: ModelMeta, c: Calibration): ModelMeta {
  return { ...meta, ...c, size: geometry(meta.bounds, c).size }
}
