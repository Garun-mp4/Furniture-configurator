import { example } from '../core/examples'
import { area, rates } from '../core/tariff'
import { trialRange } from '../core/trial'
import { rooms, samples } from '../rooms'
import { steps, faqs } from '../landing/copy'
import { checkItem, checkProject } from './products'
import { block, starter, type Draft, type Block, type Product, type PublicProduct } from './schema'

export const showcaseNames = {
  hero: 'Видео с отделками',
  catalog: 'Коллекции мебели',
  try: 'Шкаф с открывающимися дверями',
  gallery: 'Интерьеры с переходом в 3D',
  steps: 'Этапы с фото мастерской',
  faq: 'Вопросы в две колонки',
  contacts: 'Контакты на фоне мебели',
}
export type ShowcaseKind = keyof typeof showcaseNames
function entry([label, description]: string[], image = '') {
  return { label, description, product: '', image, x: 50, y: 50 }
}
export function showcaseBlock(kind: ShowcaseKind): Block {
  const b = { ...block(kind), showcase: true }
  switch (kind) {
    case 'hero':
      return {
        ...b,
        title: 'Корпусная мебель на заказ',
        subtitle: 'Изготовим и установим шкафы, стеллажи, комоды и столы по вашим размерам.',
        button: 'Рассчитать в 3D',
      }
    case 'catalog':
      return { ...b, title: 'Выберите мебель', menu: 'Каталог', button: 'Все модели' }
    case 'try':
      return {
        ...b,
        title: 'Примерьте шкаф в 3D',
        menu: '3D-конфигуратор',
        subtitle:
          'Поверните шкаф, подберите ширину и отделку. В конфигураторе можно изменить наполнение и расставить остальную мебель.',
        button: 'В конфигуратор',
      }
    case 'gallery':
      return {
        ...b,
        title: 'Идеи для дома',
        menu: 'Интерьеры',
        button: 'Открыть пример в 3D',
        entries: rooms.map((r) => entry([r.title, r.description], r.id)),
      }
    case 'steps': {
      const entries = steps.map((row) => entry(row))
      entries[1].description =
        'Подберите отделку и наполнение в конфигураторе. Откройте смету и отправьте проект на расчёт. Менеджер поможет уточнить детали.'
      return {
        ...b,
        title: 'Как заказать мебель',
        menu: 'Как заказать',
        button: 'Обсудить проект',
        entries,
      }
    }
    case 'faq':
      return {
        ...b,
        title: 'Частые вопросы',
        menu: 'Вопросы',
        button: 'Задать свой вопрос',
        entries: [
          ...faqs.slice(0, 2).map((row) => entry(row)),
          entry([
            'Можно ли вернуться к проекту позже?',
            'В меню «Сохранить проект» выберите «Сохранить копию». Она останется в разделе «Мои проекты» в этом браузере. Чтобы продолжить на другом устройстве, скачайте проект и откройте файл в конфигураторе этой компании.',
          ]),
          entry([
            'Что входит в стоимость на экране?',
            'Конфигуратор показывает предварительную стоимость выбранной мебели. Точную цену, доставку и монтаж согласуем после замера.',
          ]),
          entry([
            'Как передать проект менеджеру?',
            'Откройте смету и нажмите «Получить точный расчёт». Укажите контакты, подтвердите номер и отправьте проект. Менеджер получит его вместе с заявкой.',
          ]),
        ],
      }
    case 'contacts':
      return {
        ...b,
        title: 'Обсудим ваш проект?',
        subtitle:
          'Пришлите план комнаты или фото места под мебель. Поможем с размерами, отделкой и расчётом.',
      }
  }
}

type Offer = Product | PublicProduct
// Check every distinct cabinet construction and both ends of the slider.
// The width step must also be supported between the endpoints.
function scenes(b: Block) {
  switch (b.kind) {
    case 'hero':
      return samples.map((finish) => ({ room: 'living', finish }))
    case 'gallery':
      return rooms.map((r) => ({ room: r.id }))
    case 'try':
      return samples.flatMap((finish) =>
        [trialRange.min, trialRange.min + trialRange.step, trialRange.initial, trialRange.max].map(
          (width) => ({ room: 'cabinet', finish, width: String(width) }),
        ),
      )
    default:
      return []
  }
}
// Geometry is identical for every company. Only check copies against the current catalog.
const requirementsByKind = new Map<Block['kind'], ReturnType<typeof exampleItems>>()
function exampleItems(b: Block) {
  return scenes(b).flatMap((params) => example(new URLSearchParams(params))!.items)
}
function required(b: Block) {
  const saved = requirementsByKind.get(b.kind)
  if (saved) return saved
  const items = exampleItems(b)
  requirementsByKind.set(b.kind, items)
  return items
}
function fits(p: Offer, items: ReturnType<typeof required>) {
  if (p.status !== 'available' || p.variants.length) return false
  try {
    for (const item of items) checkItem({ ...item, product: p.id }, p, {})
    return true
  } catch {
    return false
  }
}
export function supported(b: Block, products: Offer[]) {
  const items = required(b)
  return [...new Set(items.map((i) => i.sku))].every((template) =>
    products.some(
      (p) =>
        b.products.includes(p.id) &&
        p.template === template &&
        fits(
          p,
          items.filter((i) => i.sku === template),
        ),
    ),
  )
}

export function prepareShowcase(d: Draft, single?: Block) {
  const blocks = single
    ? [{ ...single, products: [] as string[] }]
    : (Object.keys(showcaseNames) as ShowcaseKind[]).map(showcaseBlock)
  const products = d.products.slice()
  const taken = new Set(
    products.flatMap((p) => [p.sku, ...p.variants.map((v) => v.sku)]).map((s) => s.toUpperCase()),
  )
  const requirements = blocks.map(required)
  const items = requirements.flat()
  for (const template of new Set(items.map((i) => i.sku))) {
    const matches = items.filter((i) => i.sku === template)
    let product = products.find((p) => p.template === template && fits(p, matches))
    if (!product) {
      product = { ...starter(template), fromTemplate: true, status: 'available', priceMode: 'parts' }
      const sku = product.sku
      for (let n = 2; taken.has(product.sku); n++) product.sku = sku + '-' + n
      products.push(product)
      taken.add(product.sku)
    }
    const id = product.id
    blocks.forEach((b, index) => {
      if (requirements[index].some((i) => i.sku === template)) b.products = [...b.products, id]
    })
  }
  const added = products.slice(d.products.length)
  const patch: Partial<Draft> = single
    ? {}
    : {
        publishPage: true,
        cta: 'Связаться',
        contactCta: true,
        font: 'Inter',
        accent: '#0066cc',
        ink: '#1d1d1f',
        paper: '#ffffff',
      }
  if (added.length) {
    patch.products = products
    if (!d.tariff) patch.tariff = { area, rates }
  }
  return { blocks, patch, added }
}

export function showcaseProject(
  site: { company: string; release: number; products: Offer[] },
  b: Block,
  params: URLSearchParams,
) {
  const scene = params.get('scene')
  const room =
    b.kind === 'hero'
      ? 'living'
      : b.kind === 'try'
        ? 'cabinet'
        : b.kind === 'gallery' && rooms.find((r) => r.id === scene)?.id
  if (!room) throw Error('Этот интерьер недоступен')
  const sample = example(
    new URLSearchParams({
      room,
      finish: b.kind === 'gallery' ? '' : params.get('finish') || 'walnut',
      width: params.get('width') || '',
    }),
  )!
  const offers = site.products.filter((p) => b.products.includes(p.id))
  for (const item of sample.items) item.product = offers.find((p) => p.template === item.sku)?.id
  return checkProject(
    { ...sample, company: site.company, release: site.release },
    site.company,
    offers,
    {},
  )
}
