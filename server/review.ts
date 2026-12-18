import { allBlocks, type Product } from '../src/platform/schema'
import { productItem, checkItem, dimension, axes } from '../src/platform/products'
import { family, normalize, fixedItem, isChest } from '../src/core/catalog'
import { generate } from '../src/core/parts'
import { finishes, type Finish } from '../src/core/model'
import { area, rates, rateNames } from '../src/core/tariff'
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
          let model = productItem(product, s.models, v?.id)
          if (side !== 'value' && !fixedItem(model)) {
            const full = side === 'max'
            if (family(model) === 'wardrobe') {
              model.loft = full && p.loft
              model.light = full && p.light
              model.doors = model.doors.map((d) => ({ ...d, mirror: full && p.mirror }))
              if (!full && p.modes.includes('none')) model.mode = 'none'
            }
            if (isChest(model) || model.pedestal)
              model.heights = Array(full ? p.drawers : Math.min(1, p.drawers)).fill(150)
            model = normalize({
              ...model,
              sections: model.sections.map((sec) => ({
                ...sec,
                drawers: full ? p.drawers : 0,
                shelves: Array(full ? p.shelves : 0).fill(0),
                rod: full && p.rod,
              })),
            })
          }
          const o = checkItem(model, p, s.models)
          const parts = o.asset ? [] : generate(o)
          const line = priceLine(o, p, s)
          return {
            side,
            sku: line.sku,
            size: [o.w, o.h, o.d].join(' × '),
            sections: o.sections.length,
            contents: o.asset
              ? '3D-модель'
              : (['door', 'drawer', 'shelf', 'rod'] as const)
                  .map(
                    (role, i) =>
                      ['створок', 'ящиков', 'полок', 'штанг'][i] +
                      ' ' +
                      parts.filter((x) => x.role === role).length,
                  )
                  .join(', ') +
                (o.loft ? ' · антресоль' : '') +
                (o.light ? ' · подсветка' : '') +
                (o.doors.some((d) => d.mirror) && o.mode !== 'none' ? ' · зеркало' : ''),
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
      details: [
        ...(p.priceMode === 'parts' && site.tariff
          ? [
              'Коэффициент изделия × ' + p.markup,
              ...Object.entries(site.tariff.area).map(
                ([m, n]) => finishes[m as Finish][0] + ' · ' + n + ' ₽/м²',
              ),
              ...Object.entries(site.tariff.rates).map(
                ([k, n]) => rateNames[k as keyof typeof rates] + ' · ' + n,
              ),
            ]
          : []),
        ...Object.entries(p.extras).map(
          ([m, n]) => 'Доплата · ' + finishes[m as Finish][0] + ' · ' + n + ' ₽',
        ),
        ...p.variants.filter((v) => v.extra).map((v) => 'Вариант ' + v.sku + ' · +' + v.extra + ' ₽'),
        ...(p.incompatible ?? []).map(
          (pair) => 'Несовместимы · ' + finishes[pair.body][0] + ' / ' + finishes[pair.front][0],
        ),
      ],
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
