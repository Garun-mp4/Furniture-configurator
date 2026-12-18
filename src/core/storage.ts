import { projectSchema, rectangle, uid, type Project } from './model'
import { catalog, make, normalize } from './catalog'
import { invalidRoom, problem } from './placement'
import { draftPrefix, projectCheck } from './drafts'
export function parse(text: string) {
  if (text.length > 2000000) throw Error('Слишком большой файл')
  const data = JSON.parse(text)
  if (data?.version === 1) {
    const r = data.room
    data.version = 2
    data.room = { ...r, id: uid(), vertices: rectangle(r.w, r.d), obstacles: [] }
  }
  const p = projectSchema.parse(data)
  const check = projectCheck()
  if (check) return check(p)
  if (p.company || p.items.some((o) => o.product || o.asset))
    throw Error('Откройте проект на витрине исходной компании.')
  const ids = [...p.items, ...p.room.openings, ...p.room.obstacles, ...p.room.vertices].map((o) => o.id)
  if (new Set(ids).size !== ids.length || invalidRoom(p.room)) throw Error('Некорректная комната')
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
export function save(p: Project, key = 'auto') {
  localStorage.setItem(draftPrefix() + key, JSON.stringify(p))
}
export function load(key = 'auto') {
  const s = localStorage.getItem(draftPrefix() + key)
  return s ? parse(s) : undefined
}
export function list() {
  const prefix = draftPrefix()
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .map((k) => k.slice(prefix.length))
    .filter((key) => /^[pd]\d+$/.test(key))
    .sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))
}
export function remove(key: string) {
  localStorage.removeItem(draftPrefix() + key)
}
export function download(name: string, data: string | Blob, type = 'text/plain') {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type }) : data)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
