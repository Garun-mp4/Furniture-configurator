import { showcaseProject } from './showcase'
import { api } from './api'
import { normalize, catalog, resizeSections, capacity, family, isRack } from '../core/catalog'
import { type Finish, type Project, type Item } from '../core/model'
import { productItem, dimension, axes, roomWith, checkItem } from './products'
import { interiorUrl, type Showroom, type PublicProduct, type Quote } from './schema'

export type Store = {
  design?: boolean
  thumbnail?: boolean
  widget?: boolean
  handoff?: string
  site: Showroom
  key?: string
  base: string
  path: string
  media: (asset: string, part?: string) => string
  estimate: (project: Project, signal?: AbortSignal) => Promise<{ quote: Quote; signature: string }>
}
export function storefront(site: Showroom, key?: string): Store {
  const path = 'store/' + site.slug
  const base = key ? '/preview' : location.pathname.startsWith('/s/') ? '/s/' + site.slug : ''
  return {
    site,
    key,
    base,
    path,
    media: (id, part = 'web') =>
      interiorUrl(id) ||
      (id
        ? key
          ? '/api/guest-media/' + site.grant + '/' + id + '/' + part
          : '/api/' + path + '/media/' + id + '/' + part
        : ''),
    estimate: (project, signal) =>
      api(key ? 'preview' : path + '/quote', { project, key }, 'POST', signal),
  }
}
export function photo(s: Store, p: PublicProduct) {
  return p.photo
    ? s.media(p.photo)
    : p.template === 'glb'
      ? s.media(p.variants[0]?.asset || p.asset, 'poster')
      : '/models/' + p.template + '.webp'
}
export function editorUrl(s: Store, p?: PublicProduct, item?: Item, room?: string, embed = false) {
  const params = new URLSearchParams()
  if (p) params.set('item', p.id)
  if (room) params.set('room', room)
  if (item) {
    if (item.variant) params.set('variant', item.variant)
    if (!item.asset || Object.keys(item.slots || {}).length) params.set('finish', item.body)
    for (const a of axes) params.set(a, String(item[a]))
    params.set('sections', String(item.sections.length))
  }
  if (s.key) params.set('edit', '1')
  if (s.handoff) params.set('via', 'widget')
  return (
    s.base +
    (s.key ? '' : embed ? '/embed' : '/edit') +
    '?' +
    params +
    (s.key ? '#' + s.key : s.handoff ? '#session-' + s.handoff : '')
  )
}
export function picked(s: Store, p: PublicProduct, params: URLSearchParams) {
  const v = params.get('variant') || undefined
  const finish = params.get('finish') as Finish
  const item = productItem(p, s.site.models, v, p.finishes.includes(finish) ? finish : undefined)
  if (!item.asset && !catalog[item.sku].fixed) {
    for (const a of axes)
      if (params.has(a)) {
        const n = Number(params.get(a)),
          r = dimension(p, a, v)
        if (n >= r.min && n <= r.max && (n - r.min) % r.step === 0) item[a] = n
      }
    const n = Number(params.get('sections'))
    if (
      (family(item) === 'wardrobe' || isRack(item)) &&
      Number.isInteger(n) &&
      n >= 1 &&
      n <= Math.min(p.maxSections, capacity(item)) &&
      n !== item.sections.length
    ) {
      item.sections = resizeSections(item, n).sections.map((s) => ({
        ...s,
        drawers: Math.min(s.drawers, p.drawers),
        rod: p.rod && s.rod,
        shelves: s.shelves.slice(0, p.shelves),
      }))
    }
  }
  return checkItem(normalize(item), p, s.site.models)
}
export function roomProject(s: Store, id: string, params = new URLSearchParams()) {
  const scene = s.site.blocks.find((x) => x.showcase && x.id === id)
  if (scene) return showcaseProject(s.site, scene, params)
  const block = s.site.blocks.find((x) => x.kind === 'rooms' && x.id === id)
  if (!block) throw Error('Комната больше недоступна')
  return roomWith(
    s.site,
    block.products.map((id) => {
      const p = s.site.products.find((o) => o.id === id)
      if (!p) throw Error('Изделие больше недоступно')
      return productItem(p, s.site.models)
    }),
  )
}
