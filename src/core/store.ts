import { create } from 'zustand'
import { example } from './examples'
import { load, save } from './storage'
import { demo, make, normalize, catalog } from './catalog'
import { extent, lockedError, scaleRoom } from './outline'
import type { Point } from './model'
import { findPlace, problem, resizeRoom, snap, invalidRoom, blocked } from './placement'
import { uid, type Item, type Project, type Room } from './model'
import type { Tool, View } from '../scene/camera'
import { closed, type Pose } from '../scene/furniture'
export type Panel = 'Мебель' | 'Комната' | 'Отделка' | 'Проект' | ''
export type Level = 'peek' | 'work' | 'large'
export type Quality = 'Авто' | 'Низкое' | 'Среднее' | 'Высокое'
export type Dialog =
  'Смета' | 'Управление' | 'Сохранить' | 'Проекты' | 'Новая комната' | 'Очистка' | 'Демонстрация' | ''
export type Target = { kind: 'corner' | 'wall' | 'obstacle'; id: string }
export type Sketch = { points: Point[]; hover?: Point; close?: boolean; angle: number; length: string }
export type Guide = {
  step: number
  view?: '3d' | 'plan'
  panel?: 'Мебель' | 'Комната'
}
type State = {
  guide?: Guide
  target?: Target
  sketch?: Sketch
  square: boolean
  fitGap: number
  preview: string
  detail: number
  opening: string
  compact: boolean
  p: Project
  id: string
  panel: Panel
  tab: number
  view: View
  tool: Tool
  pose: Pose
  edit: boolean
  grid: boolean
  dims: boolean
  magnet: boolean
  quality: Quality
  dialog: Dialog
  past: Project[]
  future: Project[]
  before?: Project
  warning: string
  info: string
  saved: string
  copy?: Item
  action: { name: string }
  mobile: boolean
  level: Level
  sheet: boolean
  full: boolean
  restoreError: boolean
}
// A room launched from the landing page is a new editable example. Its first
// change starts a separate draft, restored by this tab and listed in «Мои проекты».
const sample = typeof window !== 'undefined' ? example(new URLSearchParams(location.search)) : undefined
let draftKey =
  sample && /^d\d+$/.test(window.history.state?.formaDraft)
    ? String(window.history.state.formaDraft)
    : undefined
let initial: Project | undefined,
  error = false
try {
  initial = sample && !draftKey ? undefined : load(draftKey)
} catch {
  error = true
}
const p = initial || sample || demo()
const mobile = typeof matchMedia !== 'undefined' && matchMedia('(max-width: 1000px)').matches
export const useStore = create<State>(() => ({
  p,
  square: true,
  fitGap: 15,
  preview: '',
  detail: 0,
  opening: '',
  compact: false,
  id: '',
  panel: mobile ? '' : 'Мебель',
  tab: 0,
  view: '3d',
  tool: 'pick',
  pose: closed,
  edit: false,
  grid: false,
  dims: false,
  magnet: true,
  quality: 'Авто',
  dialog: '',
  past: [],
  future: [],
  warning: '',
  info: error ? 'Не удалось прочитать сохранение. Проверьте доступ к хранилищу.' : '',
  saved: initial ? 'Сохранено' : sample ? 'Пример' : '',
  action: { name: '' },
  mobile,
  level: 'peek',
  sheet: false,
  full: false,
  restoreError: error,
}))
export const get = useStore.getState,
  set = useStore.setState
export const selected = (s = get()) => s.p.items.find((o) => o.id === s.id)
let timeout: ReturnType<typeof setTimeout>
export function note(info: string) {
  clearTimeout(timeout)
  set({ info })
  timeout = setTimeout(() => set({ info: '' }), 3800)
}
export const action = (name: string) => set({ action: { name } })
export function view(v: View) {
  if (get().sketch && v !== 'plan') {
    note('Сначала замкните контур или отмените рисование.')
    return
  }
  set({ view: v, dims: v === 'plan' || get().dims, edit: false, pose: closed, action: { name: 'view' } })
}
export function choose(id: string, section?: number) {
  const s = get()
  if (s.edit && id !== s.id) return
  const same = id === s.id
  const inside = same && s.pose.inside
  set({
    id,
    target: undefined,
    preview: '',
    compact: false,
    dims: id && !same ? true : s.mobile && !id && s.view !== 'plan' ? false : s.dims,
    pose: inside ? { ...s.pose, section: section ?? s.pose.section } : same ? s.pose : closed,
    tab: inside ? 2 : same ? s.tab : 0,
    sheet: !!id,
    level: same ? s.level : 'peek',
    tool: s.mobile && !same ? 'pick' : s.tool,
    warning: '',
    panel: s.mobile ? '' : s.panel,
  })
}
export function setLevel(level: Level) {
  set({
    level,
    tool: 'pick',
    ...(level === 'peek' ? { edit: false, pose: closed, tab: 0 } : {}),
  })
}
export function begin() {
  if (!get().before) set({ before: get().p })
}
function history(past: Project[], p: Project) {
  return [...past.slice(-59), p]
}
export function finish() {
  const { before, p, past, warning } = get()
  if (!before) return
  if (warning) {
    set({ p: before, before: undefined, warning: '' })
    persist()
    note(warning)
    return
  }
  if (before !== p && p.items.some((o) => o.id === get().id && blocked(o, p.room)))
    note('Предмет может перекрывать окно или дверь.')
  if (before !== p) set({ past: history(past, before), future: [] })
  set({ before: undefined })
  persist()
}
export function commit(p: Project) {
  const s = get()
  set({ p, warning: '', saved: '', ...(!s.before ? { past: history(s.past, s.p), future: [] } : {}) })
}
export function travel(redo = false) {
  finish()
  const s = get(),
    list = redo ? s.future : s.past,
    p = list.at(-1)
  if (!p) return
  const id = p.items.some((o) => o.id === s.id) ? s.id : ''
  set({
    p,
    id,
    sheet: s.mobile && !id && !s.panel && !s.preview ? false : s.sheet,
    tool: s.mobile && !id ? 'pick' : s.tool,
    tab: 0,
    preview: s.mobile ? s.preview : '',
    pose: closed,
    warning: '',
    edit: false,
    saved: '',
    past: redo ? history(s.past, s.p) : list.slice(0, -1),
    future: redo ? list.slice(0, -1) : history(s.future, s.p),
  })
}
export function change(update: Partial<Item>, magnet = false) {
  const s = get(),
    o = selected(s)
  if (!o) return
  const { x, z, angle, y, body, front, hardware, decor } = { ...o, ...update }
  let next = normalize(
    catalog[o.sku].fixed ? { ...o, x, z, angle, y, body, front, hardware, decor } : { ...o, ...update },
  )
  if (magnet && s.magnet) next = snap(next, s.p)
  if ((next.w !== o.w || next.d !== o.d || next.angle !== o.angle) && problem(next, s.p)) {
    const alt = findPlace(next, s.p)
    if (alt && Math.hypot(alt.x - o.x, alt.z - o.z) < Math.max(o.d, o.w) * 0.55) next = alt
  }
  const warning = problem(next, s.p)
  if (warning && !s.before) {
    note(warning)
    return
  }
  commit({ ...s.p, items: s.p.items.map((i) => (i.id === o.id ? next : i)) })
  if (warning) set({ warning })
  else if (!s.before && blocked(next, s.p.room)) note('Предмет может перекрывать окно или дверь.')
}
export function room(update: Partial<Room>, base = get().before ?? get().p) {
  const old = base.room
  let r = { ...old, ...update }
  if (!update.vertices && (update.w !== undefined || update.d !== undefined))
    r = scaleRoom(old, r.w, r.d)
  if (update.h !== undefined)
    r.obstacles = r.obstacles.map((a) => (a.y === 0 && a.h === old.h ? { ...a, h: r.h } : a))
  const error = lockedError(old, r) || invalidRoom(r)
  if (error) {
    note(error)
    return false
  }
  const next = resizeRoom(base, r)
  if (!next) {
    note('Мебель не помещается. Измените габариты или переставьте предметы.')
    return false
  }
  commit(next)
  if (next.items.some((v, i) => v !== base.items[i]))
    note('Часть мебели сдвинута внутрь комнаты. Проверьте план.')
  return true
}
export function add(sku: string, source?: Item, fromCatalog = false) {
  const { p } = get()
  const item = source ? { ...source, id: uid() } : make(sku)
  if (!source || fromCatalog) {
    const box = extent(p.room.vertices)
    item.x = box.x
    item.z = box.back + item.d / 2 + 16
    if (item.h > p.room.h) {
      note('Изделие выше потолка. Уменьшите высоту.')
      return
    }
    if (item.y + item.h > p.room.h) item.y = p.room.h - item.h
  }
  const next = findPlace(item, p)
  if (!next) {
    note('Нет свободного места. Увеличьте комнату или передвиньте мебель.')
    return
  }
  commit({ ...p, items: [...p.items, next] })
  set({ edit: false })
  choose(next.id)
  if (blocked(next, p.room)) note('Предмет может перекрывать окно или дверь.')
  if (fromCatalog) set({ tab: get().mobile ? 0 : 3, tool: 'move' })
  if (get().view !== 'plan') action('focus')
}
export function resetItem() {
  const o = selected()
  if (!o) return
  change({ ...make(o.sku), id: o.id, x: o.x, z: o.z, y: o.y, angle: o.angle })
  set({ pose: closed })
}
export function drop() {
  const { p, id } = get()
  if (!id) return
  commit({ ...p, items: p.items.filter((o) => o.id !== id) })
  set({ edit: false, id: '', pose: closed, sheet: false, tool: 'pick' })
}
export function replace(p: Project, isDemo = false) {
  commit(p)
  set({
    id: '',
    preview: '',
    tool: 'pick',
    detail: 0,
    target: undefined,
    sketch: undefined,
    compact: false,
    dims: !isDemo,
    pose: closed,
    edit: false,
    sheet: false,
    dialog: '',
    view: '3d',
    action: { name: 'demo' },
    panel: get().mobile ? '' : isDemo ? 'Мебель' : 'Комната',
  })
}
// Closing an unchanged catalog preview must not overwrite edits saved by a newer tab.
let persisted: Project | undefined = initial
export function persist() {
  const { before, p, restoreError } = get()
  if (before || restoreError) return
  try {
    if (sample && p === sample && !draftKey) return
    if (sample && !draftKey) {
      draftKey = 'd' + Date.now()
      window.history.replaceState({ ...window.history.state, formaDraft: draftKey }, '')
    }
    if (p !== persisted) save(p, draftKey)
    persisted = p
    set({ saved: 'Сохранено' })
  } catch {
    set({ saved: 'Ошибка записи' })
    note('Нет доступа к хранилищу или оно заполнено. Экспортируйте JSON.')
  }
}
let timer: ReturnType<typeof setTimeout>
useStore.subscribe((s, old) => {
  if (s.p !== old.p && !s.before) {
    clearTimeout(timer)
    timer = setTimeout(persist, 350)
  }
})
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    finish()
    persist()
  })
  window.addEventListener('pointerup', () => finish())
  window.addEventListener('pointercancel', () => finish())
  window.addEventListener('blur', () => finish())
}
