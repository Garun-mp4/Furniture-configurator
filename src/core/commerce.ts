import type { ReactNode } from 'react'
import type { Item, Project } from './model'
import type { PublicProduct, Quote, QuoteLine } from '../platform/schema'
import type { Store } from '../platform/shopContext'
import { catalog, make, type Family } from './catalog'

export type EditorContext = {
  store: Store
  initial?: Item
  manager?: { lead: string; id: string }
  simple: (project: Project, preview?: Item) => void
  readonly: boolean
  error: string
  quote?: Quote
  lines: WeakMap<Item, QuoteLine>
  list: Record<
    string,
    {
      name: string
      w: number
      h: number
      d: number
      fixed?: boolean
      family: Family
      category: string
      price: string
      photo: string
    }
  >
  create: (id: string, variant?: string) => Item
  validate: (item: Item) => Item
  capacity: (items: Item[]) => string
  checkout: (project: Project) => ReactNode
  track: (name: string, product?: string) => void
}
// Installed only by a storefront before dynamically loading the existing editor.
// No per-request global configuration on the server.
export let commerce: EditorContext | undefined
export function connectEditor(context: EditorContext) {
  if (typeof window === 'undefined' || commerce) throw Error('Редактор уже настроен')
  commerce = context
}
export const productKey = (o: Item) => o.product || o.sku
export const offer = (o: Item): PublicProduct | undefined =>
  commerce?.store.site.products.find((p) => p.id === o.product)
export const itemName = (o: Item) => offer(o)?.name || catalog[o.sku]?.name || 'Недоступное изделие'
export const createItem = (key: string, variant?: string) =>
  commerce ? commerce.create(key, variant) : make(key)
export const hasProduct = (key: string) => Object.hasOwn(commerce?.list || catalog, key)
export function realProject(p: Project) {
  return commerce
    ? { ...p, company: commerce.store.site.company, release: commerce.store.site.release }
    : p
}
