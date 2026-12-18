import { allBlocks, type Product } from '../src/platform/schema'
import { productItem, checkItem, dimension, axes } from '../src/platform/products'
import { area, rates } from '../src/core/tariff'
import { DB, ensure, json, type Company } from './db'
import { priceLine, release, type Snapshot } from './pricing'

function fingerprint(db: DB, c: Company, s: Snapshot, p: Product) {
  const { assembly, delivery, zones, serviceTerms, included, tariff } = s.site
  const assets = [p.asset, ...p.variants.map((v) => v.asset)].filter(Boolean).map((id) => s.models[id])
  return db.hash(
    'review:v1:' + c.id,
    json([
      p,
      assets,
      p.priceMode === 'parts' ? tariff : null,
      assembly,
      delivery,
      zones,
      included,
      serviceTerms,
    ]),
  )
}
function outstanding(db: DB, c: Company, s: Snapshot) {
  const approved = new Set([
    ...(s.approvals ?? []),
    ...(c.published ? (release(db, c).approvals ?? []) : []),
  ])
  return s.site.products
    .map((p) => ({ p, key: fingerprint(db, c, s, p) }))
    .filter(({ key }) => !approved.has(key))
}
export function approve(db: DB, c: Company, s: Snapshot, keys: string[]) {
  const missing = outstanding(db, c, s).find((x) => !keys.includes(x.key))
  ensure(!missing, 'Проверьте цену и комплектацию · ' + missing?.p.sku, 422)
  s.approvals = s.site.products.map((p) => fingerprint(db, c, s, p))
}
export function priceReview(db: DB, c: Company, s: Snapshot) {
  const { site } = s
  return outstanding(db, c, s).map(({ p, key }) => {
    const scenes = allBlocks(site)
      .filter((b) => b.products.includes(p.id) || b.entries.some((e) => e.product === p.id))
      .map((b) => b.title || b.kind)
    const samples = (p.variants.length ? p.variants : [undefined]).flatMap((v) => {
      const sample = (side: 'min' | 'value' | 'max') => {
        const product = { ...p }
        if (side !== 'value' && p.template !== 'glb') {
          for (const a of axes) {
            const r = dimension(p, a, v?.id)
            product[a] = {
              ...p[a],
              value: r.min + (side === 'min' ? 0 : Math.floor((r.max - r.min) / r.step) * r.step),
            }
          }
          if (side === 'min') product.sections = 1
          if (side === 'max') product.sections = p.maxSections
        }
        try {
          const o = checkItem(productItem(product, s.models, v?.id), p, s.models)
          const line = priceLine(o, p, s)
          return {
            side,
            sku: line.sku,
            size: [o.w, o.h, o.d].join(' × '),
            sections: o.sections.length,
            amount: line.amount,
          }
        } catch (e) {
          return { side, sku: v?.sku || p.sku, error: (e as Error).message }
        }
      }
      return p.template === 'glb' ? [sample('value')] : [sample('min'), sample('value'), sample('max')]
    })
    return {
      key,
      sku: p.sku,
      name: p.name,
      scenes,
      samples,
      auto: !!p.fromTemplate,
      example: p.priceMode === 'parts' && json(site.tariff) === json({ area, rates }),
      fixed: p.priceMode === 'fixed',
      services: [
        site.zones
          .filter((z) => !z.exclude)
          .map((z) => z.city)
          .join(', '),
        ...(['assembly', 'delivery'] as const).map(
          (k) =>
            (k === 'assembly' ? 'Монтаж ' : 'Доставка ') +
            (site[k] ? site[k] + ' ₽' : site.included?.includes(k) ? 'включено' : 'после замера'),
        ),
        site.serviceTerms,
      ]
        .filter(Boolean)
        .join(' · '),
    }
  })
}
