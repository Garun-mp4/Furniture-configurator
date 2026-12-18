import { generate } from '../core/parts'
import {
  catalog,
  make,
  normalize,
  resizeSections,
  capacity,
  limits,
  family,
  isRack,
  isChest,
} from '../core/catalog'
import {
  itemSchema,
  projectSchema,
  emptyRoom,
  type Item,
  type Project,
  type Finish,
} from '../core/model'
import { problem, invalidRoom, nearestWall } from '../core/placement'
import { suggestPlace } from '../core/catalogPlacement'
import type { Product, PublicProduct, ModelMeta, Showroom } from './schema'

export function projectFinishes(item: Item) {
  // A GLB only sells explicit slot replacements. Built-in rails, lamps and rods
  // have unit rates and no selectable finish.
  if (item.asset) return new Set(Object.values(item.slots || {}))
  return new Set(
    generate(item)
      .filter((p) => !['light', 'rod', 'rail'].includes(p.role))
      .map((p) => p.mat),
  )
}

export class ProductError extends Error {}
function check(test: unknown, message: string): asserts test {
  if (!test) throw new ProductError(message)
}
type Offer = Product | PublicProduct
export type Models = Record<string, ModelMeta>
export const axes = ['w', 'h', 'd'] as const
export const axisNames = { w: 'Ширина', h: 'Высота', d: 'Глубина' }
export function selectedVariant(p: Offer, key?: string) {
  if (!p.variants.length) {
    check(!key, 'Неизвестный вариант')
    return undefined
  }
  const choice = p.variants.find((v) => v.enabled && (!key || key === v.id))
  check(choice, 'Этот вариант временно недоступен')
  return choice
}
export function dimension(p: Offer, axis: (typeof axes)[number], variant?: string) {
  const v = selectedVariant(p, variant)?.[axis]
  return v ? { min: v, max: v, step: 1, value: v } : p[axis]
}
export function palette(p: Offer, role: 'bodyFinishes' | 'frontFinishes' | 'supports' | 'fittings') {
  if (role === 'supports' || role === 'fittings')
    return (
      p[role] ??
      Array.from(
        new Set<Finish>([
          'black',
          'steel',
          ...p.finishes.filter((f) => f !== 'glass' && f !== 'mirror'),
          ...(p.template === 'glb' ? [] : [make(p.template).hardware]),
        ]),
      )
    )
  return p.finishes.filter((f) => !p[role] || p[role].includes(f))
}
export function hardwareChoices(p: Offer, item: Item) {
  const parts = generate(normalize(item))
  const legs = parts.some((t) => t.role === 'leg'),
    handles = parts.some((t) => t.role === 'handle')
  const fittings = palette(p, 'fittings')
  return legs ? palette(p, 'supports').filter((f) => !handles || fittings.includes(f)) : fittings
}
export function productItem(p: Offer, models: Models, variantId?: string, finish?: Finish): Item {
  const v = selectedVariant(p, variantId)
  const mat = v?.finish || finish || palette(p, 'bodyFinishes')[0]
  check(mat && p.finishes.includes(mat), 'Выберите доступную отделку')
  if (p.template === 'glb') {
    const asset = v?.asset || p.asset
    const model = models[asset]
    check(model, 'Версия 3D-модели недоступна. Выберите другую версию или запросите восстановление.')
    const [w, h, d] = model.size
    return {
      ...make('cube'),
      sku: model.wall ? 'wall-glb' : 'glb',
      asset,
      w,
      h,
      d,
      y: model.wall ? model.height : 0,
      product: p.id,
      variant: v?.id,
      body: mat,
      front: mat,
      slots: Object.fromEntries(
        p.slots
          .filter((s) => (v?.finish || finish) && s.finishes.includes(mat))
          .map((s) => [s.index, mat]),
      ),
    }
  }
  check(Object.hasOwn(catalog, p.template), 'Неизвестный тип изделия')
  const base = make(p.template)
  const fronts = palette(p, 'frontFinishes')
  const front = v?.finish || (fronts.includes(mat) ? mat : fronts[0])
  check(front, 'Выберите доступный фасад')
  const item: Item = {
    ...base,
    product: p.id,
    variant: v?.id,
    body: mat,
    front,
    t: p.thickness ?? base.t,
    doors: base.doors.map((d) => ({ ...d, mat: front })),
    w: v?.w ?? p.w.value,
    h: v?.h ?? p.h.value,
    d: v?.d ?? p.d.value,
    mode: family(base) === 'wardrobe' ? p.modes[0] : 'none',
  }
  if (p.supports || p.fittings) {
    const choices = hardwareChoices(p, item)
    item.hardware = choices.includes(base.hardware) ? base.hardware : (choices[0] ?? base.hardware)
  }
  if (catalog[p.template].fixed) return item
  const o = resizeSections(item, p.sections, p)
  if (isChest(o) || o.pedestal) o.heights = o.heights.slice(0, p.drawers)
  return normalize(o)
}
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) => (typeof v === 'number' ? Math.round(v * 100000) / 100000 : v))
}
export function checkItem(raw: Item, p: Offer, models: Models) {
  check(
    p.status === 'available' && raw.product === p.id,
    'Товар снят с публикации или принадлежит другой компании',
  )
  const base = itemSchema.parse(productItem(p, models, raw.variant))
  const item = itemSchema.parse(raw)
  check(
    base.sku === item.sku && base.variant === item.variant && base.asset === item.asset,
    'Выберите актуальную модель и вариант',
  )
  const allowed = selectedVariant(p, item.variant)?.finish
  const valid = (m: Finish) => p.finishes.includes(m) && (!allowed || m === allowed)
  check(valid(item.body) && valid(item.front), 'Эта отделка недоступна')
  if (base.asset) {
    if (allowed) check(canonical(base.slots) === canonical(item.slots), 'Отделка задана вариантом')
    for (const [index, mat] of Object.entries(item.slots ?? {})) {
      check(
        p.slots.some((s) => String(s.index) === index && s.finishes.includes(mat)),
        'Недопустимая замена материала',
      )
    }
    const normalized = {
      ...base,
      id: item.id,
      x: item.x,
      z: item.z,
      angle: item.angle,
      slots: item.slots,
      body: item.body,
      front: item.front,
    }
    check(
      canonical(item) === canonical(itemSchema.parse(normalized)),
      'Габариты и крепление GLB нельзя менять',
    )
    return item
  }
  for (const a of axes) {
    const r = dimension(p, a, item.variant)
    check(
      item[a] >= r.min && item[a] <= r.max && (item[a] - r.min) % r.step === 0,
      axisNames[a] + ' вне разрешённого диапазона или шага',
    )
  }
  check(!item.slots && item.sections.length <= p.maxSections, 'Проверьте число секций')
  check(!item.loft || p.loft, 'Антресоль недоступна')
  check(!item.light || p.light, 'Подсветка недоступна')
  if (family(item) === 'wardrobe') {
    check(p.modes.includes(item.mode), 'Недоступная конструкция фасада')
    check(
      item.doors.every((d) => valid(d.mat) && !d.color && (!d.mirror || p.mirror)),
      'Проверьте отделку фасадов',
    )
  }
  if (isChest(item) || item.pedestal) check(item.heights.length <= p.drawers, 'Превышено число ящиков')
  check(
    item.sections.every(
      (s) => s.drawers <= p.drawers && s.shelves.length <= p.shelves && (!s.rod || p.rod),
    ),
    'Проверьте наполнение секций',
  )
  if (catalog[item.sku].fixed) {
    const { id, x, z, y, angle, front, body, hardware, decor } = item
    check(
      canonical(item) === canonical({ ...base, id, x, z, y, angle, front, body, hardware, decor }),
      'Параметры готового изделия изменены',
    )
  }
  const normalized = normalize(item)
  check(canonical(item) === canonical(normalized), 'Параметры конструкции несовместимы')
  check(!p.thickness || item.t === p.thickness, 'Проверьте толщину материала')
  check(palette(p, 'bodyFinishes').includes(item.body), 'Этот материал корпуса недоступен')
  const parts = generate(normalized)
  if (parts.some((t) => t.role === 'handle' || t.role === 'leg'))
    check(hardwareChoices(p, item).includes(item.hardware), 'Материал опор или фурнитуры недоступен')
  for (const part of parts)
    if (part.role === 'drawer' || part.role === 'door') {
      check(palette(p, 'frontFinishes').includes(part.mat), 'Недоступная отделка фасадов')
      check(
        !p.incompatible?.some((x) => x.body === item.body && x.front === part.mat),
        'Корпус и фасад несовместимы',
      )
    }
  return normalized
}
export function checkProduct(p: Product, models: Models) {
  check(p.sku && p.name && p.category, 'Заполните артикул, название и категорию')
  check(p.finishes.length, 'Укажите доступные отделки')
  check(!p.variants.length || p.variants.some((v) => v.enabled), 'Нет доступных вариантов')
  check(new Set(p.variants.map((v) => v.id)).size === p.variants.length, 'Повтор варианта')
  check(
    p.priceMode !== 'fixed' || (p.price && p.price > 0),
    'Задайте цену выше нуля или выберите «По запросу»',
  )
  if (p.template === 'glb') {
    check(p.priceMode !== 'parts', 'Для GLB нужна фиксированная цена или расчёт по запросу')
    check(new Set(p.slots.map((s) => s.index)).size === p.slots.length, 'Удалите повтор материала')
  } else {
    const e = catalog[p.template],
      range = limits[e.family]
    check(
      !p.asset && !p.slots.length && p.variants.every((v) => !v.asset),
      'GLB привязывается к готовой модели',
    )
    axes.forEach((a, i) => {
      const r = p[a]
      check(
        r.min >= range[i * 2] &&
          r.max <= range[i * 2 + 1] &&
          r.value >= r.min &&
          r.value <= r.max &&
          (r.value - r.min) % r.step === 0,
        'Проверьте границы и шаг поля «' + axisNames[a] + '»',
      )
      if (e.fixed)
        check(
          r.min === e[a] && r.max === e[a] && p.variants.every((v) => !v[a] || v[a] === e[a]),
          'Габариты готового изделия фиксированы',
        )
    })
    check(p.sections <= p.maxSections, 'Проверьте начальное число секций')
    if (e.family === 'wardrobe') check(p.modes.length, 'Нужен тип фасада')
  }
  for (const v of p.variants.length ? p.variants.filter((v) => v.enabled) : [undefined]) {
    const item = productItem(p, models, v?.id)
    if (item.asset)
      check(
        p.slots.every(
          (s) =>
            s.index < models[item.asset!].slots.length &&
            s.name &&
            s.finishes.length &&
            s.finishes.every((f) => p.finishes.includes(f)),
        ),
        'Выберите материалы существующих частей',
      )
    else {
      check(p.sections <= capacity(item), 'Для секций не хватает ширины')
      if (isRack(item) || family(item) === 'wardrobe')
        check(p.sections === item.sections.length, 'Число секций не поддерживается')
      for (const a of axes)
        check(
          !v?.[a] || (item[a] === v[a] && item[a] >= p[a].min && item[a] <= p[a].max),
          'Проверьте размеры варианта',
        )
    }
    if (item.asset && v?.finish)
      check(
        Object.values(item.slots || {}).length,
        'Выбранная отделка варианта не назначена ни одной части',
      )
    checkItem(item, p, models)
  }
}
export function complexity(items: Item[], models: Models) {
  let triangles = 0,
    memory = 0,
    parts = 0
  const seen = new Set<string>()
  for (const item of items)
    if (item.asset) {
      const meta = models[item.asset]
      if (!meta) return 'Модель недоступна. Запросите актуальную версию у компании.'
      triangles += meta.triangles
      parts += meta.parts || 1
      if (!seen.has(item.asset)) {
        seen.add(item.asset)
        memory += meta.memory || 0
      }
    }
  return triangles > 600000 || parts > 800 || memory > 128 * 1024 * 1024
    ? 'Слишком много сложных моделей в одной комнате. Уберите часть изделий.'
    : ''
}
export function checkProject(
  data: unknown,
  company: string,
  offers: Offer[],
  models: Models,
  allowEmpty = false,
) {
  const p = projectSchema.parse(data)
  check(
    p.company === company,
    'Этот файл можно открыть только на исходной витрине. Старый проект откройте в демо.',
  )
  check(p.items.length || allowEmpty, 'Сначала добавьте изделие в комнату')
  const ids = [...p.items, ...p.room.openings, ...p.room.obstacles, ...p.room.vertices].map((x) => x.id)
  check(new Set(ids).size === ids.length && !invalidRoom(p.room), 'Проверьте контур комнаты и проёмы')
  const capacityError = complexity(p.items, models)
  check(!capacityError, capacityError)
  p.items = p.items.map((item) => {
    const offer = offers.find((o) => o.id === item.product && o.status === 'available')
    check(offer, 'Товар недоступен. Удалите или замените его в проекте.')
    return checkItem(item, offer, models)
  })
  for (const item of p.items) {
    const error = problem(item, p)
    check(!error, error || 'Проверьте положение мебели')
    check(item.y + item.h <= p.room.h, 'Изделие выше потолка')
    if (item.asset && family(item) === 'wall')
      check(nearestWall(item, p.room).d <= 1, 'Придвиньте модель к стене')
  }
  return p
}
export function blankProject(site: Showroom): Project {
  return {
    version: 2,
    name: 'Мой проект',
    room: emptyRoom(),
    items: [],
    company: site.company,
    release: site.release,
  }
}
export function roomWith(site: Showroom, items: Item[]): Project {
  const p = blankProject(site)
  p.room = emptyRoom(
    Math.min(
      15000,
      Math.max(
        4100,
        items.reduce((s, o) => s + o.w + 80, 0),
      ),
    ),
    Math.max(4700, ...items.map((o) => o.d + 300)),
  )
  p.room.h = Math.max(2750, ...items.map((o) => o.h + o.y))
  for (const item of items) {
    const placed = suggestPlace(item, p)
    check(placed, 'Изделие не помещается. Измените комнату или состав.')
    p.items.push(placed)
  }
  return p
}
