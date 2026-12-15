import type { Scene, Material } from '@gltf-transform/core'
import sharp from 'sharp'
import { rotate, geometry, type Vec3 } from '../src/platform/calibration'
import type { ModelMeta } from '../src/platform/schema'
import { valid } from './assetTypes'

// A bounded, orthographic CPU raster. No GPU or network is required in the processing service.
// WebGL displays the actual PBR materials. The stills use the texture's average colour.
export async function renderModel(
  scene: Scene,
  meta: ModelMeta,
  colors: Map<Material, Vec3>,
  plan = false,
) {
  const { translation: t, factor, exact } = geometry(meta.bounds, meta)
  const [w, h, d] = exact
  const side = plan ? 512 : 840
  const yaw = plan ? 0 : 0.55,
    tilt = plan ? Math.PI / 2 : 0.38
  const a = Math.sin(yaw),
    b = Math.cos(yaw),
    c = Math.sin(tilt),
    e = Math.cos(tilt)
  const extentX = b * w + a * d,
    extentY = e * h + c * (a * w + b * d)
  const scale = (side * (plan ? 1 : 0.86)) / Math.max(extentX, extentY)
  const width = plan ? Math.max(1, Math.round(scale * extentX)) : side
  const height = plan ? Math.max(1, Math.round(scale * extentY)) : side
  const zbuffer = new Float32Array(width * height).fill(-Infinity)
  const pixels = Buffer.alloc(width * height * 4)
  const floor = Buffer.alloc(width * height)
  let visited = 0,
    painted = 0
  function triangle(points: Float32Array, i: number, j: number, k: number, rgb: Vec3, shadow = false) {
    const x = points[i],
      y = points[i + 1],
      z = points[i + 2]
    const dx = points[j] - x,
      dy = points[j + 1] - y,
      dz = points[j + 2] - z
    const ux = points[k] - x,
      uy = points[k + 1] - y,
      uz = points[k + 2] - z
    const norm = dx * uy - ux * dy
    if (Math.abs(norm) < 1e-6) return
    const left = Math.max(0, Math.floor(Math.min(x, points[j], points[k])))
    const right = Math.min(width - 1, Math.ceil(Math.max(x, points[j], points[k])))
    const top = Math.max(0, Math.floor(Math.min(y, points[j + 1], points[k + 1])))
    const bottom = Math.min(height - 1, Math.ceil(Math.max(y, points[j + 1], points[k + 1])))
    visited += (right - left + 1) * (bottom - top + 1)
    valid(
      visited <= 180_000_000,
      'Слишком много перекрывающихся поверхностей. Удалите скрытые полигоны.',
    )
    const nx = dy * uz - dz * uy,
      ny = dz * ux - dx * uz
    const light = plan
      ? 1
      : 0.69 +
        0.46 *
          Math.max(
            0,
            ((-0.42 * nx - 0.78 * ny + 0.46 * norm) * Math.sign(norm)) / Math.hypot(nx, ny, norm),
          )
    const color = rgb.map((v) => Math.max(8, Math.min(255, Math.round(v * light))))
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const sx = col + 0.5 - x,
          sy = row + 0.5 - y
        const u = (sx * uy - sy * ux) / norm,
          v = (sy * dx - sx * dy) / norm
        if (u < 0 || v < 0 || u + v > 1) continue
        const idx = row * width + col,
          depth = z + u * dz + v * uz
        if (shadow) {
          floor[idx] = 39
          continue
        }
        if (depth <= zbuffer[idx]) continue
        zbuffer[idx] = depth
        const p = idx * 4
        pixels[p] = color[0]
        pixels[p + 1] = color[1]
        pixels[p + 2] = color[2]
        pixels[p + 3] = 255
        painted++
      }
    }
  }
  scene.traverse((node) => {
    const mesh = node.getMesh()
    if (!mesh) return
    const m = node.getWorldMatrix()
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')!,
        indices = prim.getIndices()
      const projected = new Float32Array(pos.getCount() * 3)
      const ground = new Float32Array(projected.length)
      const point: Vec3 = [0, 0, 0]
      for (let i = 0; i < pos.getCount(); i++) {
        const [u, v, q] = pos.getElement(i, point)
        const r = rotate(
          [
            u * m[0] + v * m[4] + q * m[8] + m[12],
            u * m[1] + v * m[5] + q * m[9] + m[13],
            u * m[2] + v * m[6] + q * m[10] + m[14],
          ],
          meta.rot,
        )
        const x = r[0] * factor + t[0],
          y = r[1] * factor + t[1] + meta.offset - h / 2,
          z = r[2] * factor + t[2]
        projected[i * 3] = width / 2 + scale * (b * x - a * z)
        projected[i * 3 + 1] = height / 2 + scale * (c * (a * x + b * z) - e * y)
        projected[i * 3 + 2] = scale * (e * (a * x + b * z) + c * y)
        ground[i * 3] = projected[i * 3] + 0.125 * scale * (y + h / 2)
        ground[i * 3 + 1] = height / 2 + scale * (c * (a * x + b * z - 0.14 * (y + h / 2)) + (e * h) / 2)
      }
      const rgb = colors.get(prim.getMaterial()!) || [199, 193, 181]
      const index = (n: number) => 3 * (indices ? indices.getScalar(n) : n)
      for (let j = 0; j < (indices?.getCount() ?? pos.getCount()); j += 3) {
        triangle(projected, index(j), index(j + 1), index(j + 2), rgb)
        if (!plan) triangle(ground, index(j), index(j + 1), index(j + 2), rgb, true)
      }
    }
  })
  valid(painted > 0, 'В модели не видно поверхностей. Проверьте полигоны и ориентацию.')
  const raw = { width, height, channels: 4 as const }
  if (plan) return sharp(pixels, { raw }).webp({ quality: 87 }).toBuffer()
  const shadow = await sharp(floor, { raw: { width, height, channels: 1 } })
    .blur(13)
    .greyscale()
    .raw()
    .toBuffer()
  const cast = Buffer.alloc(pixels.length)
  for (let i = 0; i < width * height; i++) cast[i * 4 + 3] = shadow[i]
  return sharp({ create: { ...raw, background: '#f4f4f2' } })
    .composite([
      { input: cast, raw },
      { input: pixels, raw },
    ])
    .webp({ quality: 90 })
    .toBuffer()
}
