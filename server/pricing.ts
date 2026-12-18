import { calculate } from '../src/core/price'
import { finishes, type Item, type Project } from '../src/core/model'
import {
  checkItem,
  checkProject,
  productItem,
  selectedVariant,
  projectFinishes,
  type Models,
} from '../src/platform/products'
import type { Draft, Product, Quote, QuoteLine, Showroom } from '../src/platform/schema'
import { DB, ensure, decode, type Company } from './db'
import { access } from './access'

export type Snapshot = {
  approvals?: string[]
  examples?: boolean
  site: Draft
  models: Models
  theme: string
}
export function release(db: DB, c: Company, id = c.published) {
  ensure(id, 'Витрина не опубликована', 404)
  const data = db.value<string>('SELECT snapshot FROM releases WHERE id=? AND company=?', id, c.id)
  ensure(data, 'Нет такой версии', 404)
  return decode<Snapshot>(data)
}
export function priceLine(item: Item, p: Product, s: Snapshot): QuoteLine {
  const v = selectedVariant(p, item.variant)
  const row: QuoteLine = {
    id: item.id,
    product: p.id,
    sku: v?.sku || p.sku,
    name: p.name + (v ? ' · ' + v.name : ''),
    amount: null,
    lines: [],
    square: 0,
  }
  if (p.priceMode === 'request') return row
  if (p.priceMode === 'parts') {
    ensure(s.site.tariff, 'Заполните прайс для расчёта по деталям')
    const result = calculate(item, s.site.tariff)
    row.lines = result.lines.map((l) => ({ ...l, value: Math.round(l.value * p.markup) }))
    row.square = result.square
  } else {
    ensure(p.price && p.price > 0, 'Нужна цена выше нуля')
    row.lines.push({ name: 'Изделие', value: p.price })
  }
  if (v?.extra) row.lines.push({ name: 'Вариант · ' + v.name, value: v.extra })
  for (const mat of projectFinishes(item)) {
    const extra = p.extras[mat]
    if (extra) row.lines.push({ name: 'Доплата за отделку · ' + finishes[mat][0], value: extra })
  }
  row.amount = row.lines.reduce((a, b) => a + b.value, 0)
  ensure(
    Number.isSafeInteger(row.amount) && row.amount > 0 && row.amount <= 1_000_000_000,
    'Проверьте цену и коэффициенты',
  )
  return row
}
export function quote(p: Project, s: Snapshot, version: number): Quote {
  const items = p.items.map((item) => {
    const product = s.site.products.find((o) => o.id === item.product && o.status === 'available')
    ensure(product, 'Товар больше не доступен', 409)
    return priceLine(checkItem(item, product, s.models), product, s)
  })
  const { assembly, delivery } = s.site
  const pending = (['delivery', 'assembly'] as const).filter(
    (k) => !s.site[k] && !s.site.included?.includes(k),
  )
  const total = items.some((i) => i.amount !== null)
    ? items.reduce((sum, i) => sum + (i.amount ?? 0), 0) + assembly + delivery
    : null
  return {
    items,
    pending,
    serviceTerms: s.site.serviceTerms,
    partial: pending.length > 0 || items.some((i) => i.amount === null),
    total,
    assembly,
    delivery,
    release: version,
  }
}
export function estimate(db: DB, c: Company, data: unknown, s = release(db, c), version = c.published!) {
  const p = checkProject(data, c.id, s.site.products, s.models)
  // Strip arbitrary customer-provided names. The manager gets only the geometry, never a free-form identifier.
  p.name = 'Проект мебели'
  p.release = version
  const q = quote(p, s, version)
  const signature = db.hash('estimate:' + c.id, JSON.stringify([p, q]))
  return { project: p, quote: q, signature }
}
export function publicSite(
  db: DB,
  c: Company,
  s: Snapshot,
  preview = false,
  version = c.published || 0,
): Showroom {
  const { notify, tariff, products, ...site } = s.site
  const permission = access(db, c)
  return {
    ...site,
    theme: s.theme,
    company: c.id,
    slug: c.slug,
    release: version,
    preview,
    examples: (preview && s.examples) || undefined,
    products: products
      .filter((p) => p.status === 'available')
      .map((p) => {
        const { cost, markup, ...data } = p
        const base = priceLine(productItem(p, s.models), p, s).amount
        return { ...data, price: data.priceMode === 'fixed' ? data.price : null, base }
      }),
    models: s.models,
    accepting: !preview && permission.accepting,
    limited: !preview && !permission.edit,
  }
}
