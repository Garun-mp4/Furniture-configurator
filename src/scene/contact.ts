import type { Texture } from 'three'
import type { Item } from '../core/model'
import type { Part } from '../core/parts'
import { isTable } from '../core/catalog'

// The mask is attached to the item, so it moves and rotates without redrawing.
// Only the pieces resting on the ground get a tight penumbra.
export function supports(parts: Part[]) {
  return parts.filter((p) => p.y - p.h / 2 < 1 && (p.role === 'leg' || p.role === 'body'))
}

export function paintContact(map: Texture, item: Item, parts: Part[]) {
  const canvas = map.image as HTMLCanvasElement
  const c = canvas.getContext('2d')!
  const size = canvas.width
  const { w, d } = item
  const sx = size / (w + 360)
  const sz = size / (d + 360)
  c.clearRect(0, 0, size, size)
  c.save()
  c.translate(size / 2, size / 2)
  c.scale(sx, sz)
  const open = !item.asset && isTable(item)
  // Soft occlusion under the raised body or tabletop.
  c.globalAlpha = item.asset ? 0.78 : open ? 0.23 : item.base === 'feet' ? 0.54 : 0.76
  c.filter = 'blur(6px)'
  c.beginPath()
  if (open && item.top === 'oval') c.ellipse(0, 0, w / 2, d / 2, 0, 0, 2 * Math.PI)
  else c.rect(-w / 2, -d / 2, w, d)
  c.fill()
  c.beginPath()
  for (const p of supports(parts)) {
    const rx = p.w / 2 + 16,
      rz = p.d / 2 + 16
    if (p.shape === 'round') {
      c.moveTo(p.x + rx, p.z)
      c.ellipse(p.x, p.z, rx, rz, 0, 0, Math.PI * 2)
    } else c.rect(p.x - rx, p.z - rz, rx * 2, rz * 2)
  }
  c.globalAlpha = 0.7
  c.filter = 'blur(3px)'
  c.fill()
  c.globalAlpha = 0.9
  c.filter = 'blur(1px)'
  c.fill()
  c.restore()
  map.needsUpdate = true
}
