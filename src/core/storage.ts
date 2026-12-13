import { projectSchema, type Project } from './model'
import { catalog, make, normalize } from './catalog'
import { roomLimits, validOpening, problem } from './placement'
export function parse(text: string) {
  if (text.length > 2000000) throw Error('Слишком большой файл')
  const p = projectSchema.parse(JSON.parse(text))
  const ids = [...p.items, ...p.room.openings].map((o) => o.id)
  if (
    new Set(ids).size !== ids.length ||
    Object.entries(roomLimits).some(([k, [min, max]]) => {
      const n = p.room[k as keyof typeof roomLimits]
      return n < min || n > max
    }) ||
    p.room.openings.some((o) => !validOpening(o, p.room))
  )
    throw Error('Некорректная комната')
  p.items = p.items.map((o) => {
    if (!Object.hasOwn(catalog, o.sku)) throw Error('Неизвестная модель')
    if (catalog[o.sku].fixed) {
      const { id, x, z, y, angle, front, body, hardware, decor } = o
      return { ...make(o.sku), id, x, z, y, angle, front, body, hardware, decor }
    }
    return normalize(o)
  })
  if (p.items.some((o) => problem(o, p))) throw Error('Проверьте расположение мебели')
  return p
}
const prefix = 'mebel:v1:'
export function save(p: Project, key = 'auto') {
  localStorage.setItem(prefix + key, JSON.stringify(p))
}
export function load(key = 'auto') {
  const s = localStorage.getItem(prefix + key)
  return s ? parse(s) : undefined
}
export function list() {
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix + 'p'))
    .sort()
    .reverse()
    .map((k) => k.slice(prefix.length))
}
export function remove(key: string) {
  localStorage.removeItem(prefix + key)
}
export function download(name: string, data: string, type = 'text/plain') {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(new Blob([data], { type }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
