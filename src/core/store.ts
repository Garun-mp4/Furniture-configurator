import { create } from 'zustand'
import { example } from './examples'
import { load } from './storage'
import { draftWriter, freshKey, initialDraft } from './drafts'
import { commerce, createItem, productKey, realProject } from './commerce'
import { fixedItem } from './catalog'
import { demo, make, normalize, catalog } from './catalog'
import { placementIssue, suggestPlace, compareAt } from './catalogPlacement'
import { playCue } from './sound'
import { extent, lockedError, scaleRoom } from './outline'
import type { Point } from './model'
import { findPlace, problem, resizeRoom, snap, invalidRoom, blocked } from './placement'
import { uid, type Item, type Project, type Room } from './model'
import type { Tool, View } from '../scene/camera'
import { closed, type Pose } from '../scene/furniture'
export type Panel = 'Мебель' | 'Комната' | 'Отделка' | 'Свет' | 'Проект' | ''
export type Level = 'peek' | 'work' | 'large'
export type Quality = 'Авто' | 'Низкое' | 'Среднее' | 'Высокое'
export type Dialog =
  'Смета' | 'Управление' | 'Сохранить' | 'Проекты' | 'Новая комната' | 'Очистка' | 'Демонстрация' | ''
export type Target = { kind: 'corner' | 'wall' | 'obstacle'; id: string }
export type Sketch = {
  points: Point[]
  hover?: Point
  close?: boolean
  angle: number
  length: string
  keepFurniture?: boolean
  skipOpenings?: boolean
  skipObstacles?: boolean
}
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
  preview?: Item
  added?: Item
  sound: boolean
  catalogTip: boolean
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
  recommending: boolean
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
const sample =
  initialDraft() ??
  (typeof window !== 'undefined' ? example(new URLSearchParams(location.search)) : undefined)
let draftKey =
  typeof window !== 'undefined' && /^d\d+$/.test(window.history.state?.formaDraft)
    ? String(window.history.state.formaDraft)
    : undefined
let writeDraft: ReturnType<typeof draftWriter> | undefined
let initial: Project | undefined,
  error = false
try {
  initial = sample && !draftKey ? undefined : load(draftKey)
  if (!initial && draftKey) {
    draftKey = undefined
    if (!sample) initial = load()
  }
  if (!sample || draftKey) writeDraft = draftWriter(localStorage, draftKey)
} catch {
  draftKey = undefined
  error = true
}
export const restoredDraft = !!initial && !!draftKey
const p = initial || sample || demo()
function flag(key: string) {
  try {
    return localStorage.getItem('mebel:' + key) !== 'off'
  } catch {
    return true
  }
}
export function preference(key: 'sound' | 'catalogTip', value: boolean) {
  try {
    localStorage.setItem('mebel:' + key, value ? 'on' : 'off')
  } catch {
    /* Session only */
  }
  set(key === 'sound' ? { sound: value } : { catalogTip: value })
  if (key === 'sound' && value) playCue('place')
}
const mobile = typeof matchMedia !== 'undefined' && matchMedia('(max-width: 1000px)').matches
export const useStore = create<State>(() => ({
  p,
  square: true,
  fitGap: 15,
  sound: flag('sound'),
  catalogTip: flag('catalogTip'),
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
  recommending: false,
  dialog: '',
  past: [],
  future: [],
  warning: '',
  info: error ? 'Не удалось прочитать сохранение. Новые правки запишем в отдельный черновик.' : '',
  saved: error ? 'Ошибка чтения' : initial ? 'Сохранено' : sample ? 'Пример' : '',
  action: { name: '' },
  mobile,
  level: 'peek',
  sheet: false,
  full: false,
  restoreError: error,
}))
export const get = useStore.getState,
  set = useStore.setState
export const selected = (s = get()) => s.preview ?? s.p.items.find((o) => o.id === s.id)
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
  if (s.preview) {
    if (id === s.id && s.pose.inside && section !== undefined)
      set({ pose: { ...s.pose, section }, tab: 2 })
    return
  }
  if (s.edit && id !== s.id) return
  const same = id === s.id
  const inside = same && s.pose.inside
  set({
    id,
    target: undefined,
    preview: undefined,
    added: same ? s.added : undefined,
    compact: false,
    dims: id && !same ? true : !id && s.view !== 'plan' && s.panel !== 'Комната' ? false : s.dims,
    pose: inside ? { ...s.pose, section: section ?? s.pose.section } : same ? s.pose : closed,
    tab: inside ? 2 : same ? s.tab : 0,
    sheet: !!id,
    level: same ? s.level : 'peek',
    tool: !id || (s.mobile && !same) ? 'pick' : s.tool,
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
  if (!get().preview && !get().before) set({ before: get().p })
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
  if (commerce?.readonly || commerce?.store.site.limited) {
    note('Доступен просмотр проекта.')
    return
  }
  const s = get()
  set({
    p,
    added: undefined,
    warning: '',
    saved: '',
    ...(!s.before ? { past: history(s.past, s.p), future: [] } : {}),
  })
}
export function travel(redo = false) {
  if (get().preview) return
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
    added: undefined,
    pose: closed,
    warning: '',
    edit: false,
    saved: '',
    past: redo ? history(s.past, s.p) : list.slice(0, -1),
    future: redo ? list.slice(0, -1) : history(s.future, s.p),
  })
  if (s.sound && p.items.length !== s.p.items.length)
    playCue(p.items.length < s.p.items.length ? 'undo' : 'place')
}
export function change(update: Partial<Item>, magnet = false) {
  const s = get(),
    o = selected(s)
  if (!o) return
  const { x, z, angle, y, body, front, hardware, decor } = { ...o, ...update }
  if (commerce?.readonly || (commerce?.store.site.limited && !s.preview)) return
  let next = normalize(
    fixedItem(o)
      ? {
          ...o,
          x,
          z,
          angle,
          y,
          body,
          front,
          hardware,
          decor,
          ...(o.asset ? { slots: update.slots ?? o.slots } : {}),
        }
      : { ...o, ...update },
  )
  if (commerce) {
    try {
      if (update.variant && update.variant !== o.variant) {
        const fresh = createItem(productKey(o), update.variant)
        next = { ...fresh, id: o.id, x: o.x, z: o.z, angle: o.angle }
      }
      next = commerce.validate(next)
      const issue = commerce.capacity([...s.p.items.filter((i) => i.id !== o.id), next])
      if (issue) {
        note(issue)
        return
      }
    } catch (e) {
      note((e as Error).message)
      return
    }
  }
  if (magnet && s.magnet) next = snap(next, s.p)
  if (s.preview) {
    if (next.d !== o.d || next.w !== o.w) next = compareAt(next, o, s.p) ?? next
    set({ preview: next, warning: placementIssue(next, s.p) })
    return
  }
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
    note(
      get().sketch?.keepFurniture
        ? 'Мебель не помещается. Отключите перенос мебели и замкните контур ещё раз.'
        : 'Мебель не помещается. Измените габариты или переставьте предметы.',
    )
    return false
  }
  commit(next)
  if (next.items.some((v, i) => v !== base.items[i]))
    note('Часть мебели сдвинута внутрь комнаты. Проверьте план.')
  return true
}
let addedTimer: ReturnType<typeof setTimeout>
export function previewModel(sku: string, initial?: Item) {
  const { p, preview: previous } = get()
  if (previous && productKey(previous) === sku) return
  const o = initial || createItem(sku)
  const issue = commerce?.capacity([...p.items, o])
  if (issue) {
    note(issue)
    return
  }
  const center = extent(p.room.vertices)
  const item = suggestPlace(o, p, previous) ?? { ...o, x: center.x, z: center.z }
  const moved =
    !previous || Math.hypot(previous.x - item.x, previous.z - item.z) > Math.max(item.w, item.d) * 0.6
  set({
    preview: item,
    id: item.id,
    sheet: true,
    compact: false,
    tab: 0,
    level: 'work',
    target: undefined,
    edit: false,
    pose: closed,
    tool: 'pick',
    dims: true,
    added: undefined,
    info: '',
    warning: placementIssue(item, p),
    action: { name: moved ? 'try' : 'compare' },
  })
}
export function cancelPreview() {
  const s = get()
  if (!s.preview) return
  set({
    preview: undefined,
    id: '',
    sheet: false,
    pose: closed,
    edit: false,
    warning: '',
    info: '',
    tool: 'pick',
    dims: s.view === 'plan',
    tab: 0,
    action: { name: 'untry' },
  })
}
export function placeItem(item: Item, via: 'quick' | 'drag' | 'preview' | 'copy') {
  if (commerce?.readonly || commerce?.store.site.limited) {
    note('Доступна примерка. Сохраните проект на устройстве.')
    return
  }
  const { p, past, mobile, sound, catalogTip } = get()
  if (p.items.length >= 150) {
    note('В проекте уже 150 предметов. Удалите один, чтобы добавить новый.')
    return
  }
  const error =
    commerce?.capacity([...p.items, item]) ||
    (via === 'copy' ? problem(item, p) : placementIssue(item, p))
  if (error) {
    note(error)
    return
  }
  const next = { ...p, items: [...p.items, item] }
  commerce?.track('add', item.product)
  set({
    p: next,
    past: history(past, p),
    future: [],
    saved: '',
    added: item,
    id: item.id,
    preview: undefined,
    edit: false,
    sheet: true,
    compact: false,
    target: undefined,
    pose: closed,
    level: 'peek',
    tab: via === 'preview' && !mobile ? 3 : 0,
    tool: via === 'copy' ? 'pick' : 'move',
    warning: '',
    info: '',
    dims: true,
    panel: mobile ? '' : get().panel,
    action: { name: via === 'quick' || via === 'copy' ? 'placed' : 'settle' },
  })
  if (catalogTip && via !== 'copy') preference('catalogTip', false)
  if (sound) playCue('place')
  clearTimeout(addedTimer)
  addedTimer = setTimeout(() => set({ added: undefined }), 3500)
  if (via === 'copy' && blocked(item, p.room)) note('Предмет может перекрывать окно или дверь.')
}
export function confirmPreview() {
  const { preview } = get()
  if (preview) placeItem(preview, 'preview')
}
export function add(sku: string, source?: Item) {
  const { p, preview } = get()
  if (preview && source) return
  if (preview && productKey(preview) === sku) return confirmPreview()
  const item = source ? findPlace({ ...source, id: uid() }, p) : suggestPlace(createItem(sku), p)
  if (!item) {
    if (!source) previewModel(sku)
    note('Нет свободного места. Измените размеры или передвиньте мебель.')
    return
  }
  placeItem(item, source ? 'copy' : 'quick')
}
export function resetItem() {
  const o = selected()
  if (!o) return
  change({ ...createItem(productKey(o), o.variant), id: o.id, x: o.x, z: o.z, y: o.y, angle: o.angle })
  set({ pose: closed })
}
export function drop() {
  if (get().preview) return cancelPreview()
  const { p, id } = get()
  if (!id) return
  commit({ ...p, items: p.items.filter((o) => o.id !== id) })
  set({ edit: false, id: '', pose: closed, sheet: false, tool: 'pick' })
}
export function replace(p: Project, isDemo = false) {
  commit(realProject(p))
  set({
    id: '',
    preview: undefined,
    added: undefined,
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
let persisted: Project | undefined = initial ?? (error ? p : undefined)
export function persist() {
  if (commerce?.readonly) return
  const { before, p, restoreError } = get()
  if (before || (restoreError && p === persisted)) return
  try {
    if (sample && p === sample && !draftKey) return
    if (p !== persisted) {
      writeDraft ??= draftWriter(localStorage, sample || restoreError ? freshKey('d') : draftKey)
      const { key, forked } = writeDraft(p)
      if (key !== 'auto' && draftKey !== key) {
        window.history.replaceState({ ...window.history.state, formaDraft: key }, '')
        draftKey = key
      }
      if (forked) note('Другая вкладка изменила проект. Ваши правки сохранены отдельной копией.')
    }
    persisted = p
    set({ saved: 'Сохранено', restoreError: false })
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
