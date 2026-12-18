import { z } from 'zod'
import { catalog, limits } from '../core/catalog'
import { finishKeys, uid, type Finish } from '../core/model'
import { rates } from '../core/tariff'

const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/)
const text = z.string().trim().max(160)
const body = z.string().trim().max(5000)
export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, 'Адрес от 3 до 40 латинских букв, цифр и дефисов')
  .refine(
    (v) =>
      ![
        'www',
        'app',
        'api',
        'crm',
        'admin',
        'demo',
        'mail',
        'forma',
        'operator',
        'static',
        'assets',
        'support',
        'configurator',
      ].includes(v),
    'Этот адрес зарезервирован',
  )
const hex = z.string().regex(/^#[0-9a-f]{6}$/i)
const rubles = z.int().min(0).max(100_000_000)
const finish = z.enum(finishKeys)
const asset = z.string().regex(/^([a-f0-9]{32})?$/)
// Built-in photos belong to the template, never to a company's media library.
export const interiors = {
  living: 'Гостиная',
  work: 'Рабочее место',
  desk: 'Кабинет',
  sleep: 'Спальня',
  detail: 'Детали мебели',
} as const
const blockImage = z.union([asset, z.enum(Object.keys(interiors))])
export function interiorUrl(id: string) {
  return Object.hasOwn(interiors, id) ? '/interiors/' + id + '.webp' : ''
}
export const sizeRule = z.object({
  min: z.int().min(1).max(15000),
  max: z.int().min(1).max(15000),
  step: z.int().min(1).max(15000),
  value: z.int().min(1).max(15000),
})
const variantSchema = z.object({
  id: key,
  name: text.min(1),
  sku: text.min(1),
  extra: rubles,
  enabled: z.boolean(),
  asset,
  finish: finish.optional(),
  w: z.int().positive().optional(),
  h: z.int().positive().optional(),
  d: z.int().positive().optional(),
})
export const productSchema = z.object({
  id: key,
  sku: text.max(60),
  name: text,
  category: text,
  description: body,
  photo: asset,
  status: z.enum(['draft', 'available', 'archive']),
  template: z.string().refine((k) => k === 'glb' || Object.hasOwn(catalog, k)),
  asset,
  variants: z.array(variantSchema).max(40),
  samples: z
    .array(
      z.object({
        code: key,
        finish,
        photo: asset,
        roles: z
          .array(z.enum(['body', 'front']))
          .min(1)
          .max(2),
      }),
    )
    .max(28)
    .optional(),
  fromTemplate: z.boolean().optional(),
  bodyFinishes: z.array(finish).max(14).optional(),
  frontFinishes: z.array(finish).max(14).optional(),
  supports: z.array(finish).max(14).optional(),
  fittings: z.array(finish).max(14).optional(),
  incompatible: z
    .array(z.object({ body: finish, front: finish }))
    .max(196)
    .optional(),
  thickness: z.int().min(16).max(60).optional(),
  priceMode: z.enum(['fixed', 'parts', 'request']),
  price: rubles.nullable(),
  cost: rubles.nullable(),
  markup: z.number().min(0.01).max(100),
  w: sizeRule,
  h: sizeRule,
  d: sizeRule,
  finishes: z.array(finish).max(14),
  sections: z.int().min(1).max(8),
  maxSections: z.int().min(1).max(8),
  modes: z.array(z.enum(['swing', 'slide', 'none'])).max(3),
  drawers: z.int().min(0).max(7),
  shelves: z.int().min(0).max(12),
  extras: z.partialRecord(finish, rubles),
  mirror: z.boolean(),
  light: z.boolean(),
  rod: z.boolean(),
  loft: z.boolean(),
  slots: z
    .array(z.object({ index: z.int().min(0).max(63), name: text, finishes: z.array(finish).max(14) }))
    .max(32),
})
export type Product = z.infer<typeof productSchema>
export function starter(template = 'swing'): Product {
  const e = catalog[template] || catalog.swing
  const range = limits[e.family]
  const axis = (value: number, i: number) => ({
    min: e.fixed ? value : range[i],
    max: e.fixed ? value : range[i + 1],
    step: 1,
    value,
  })
  return {
    id: uid(),
    sku: template.toUpperCase(),
    name: template === 'glb' ? 'Модель GLB' : e.name,
    category:
      template === 'glb'
        ? 'Готовые изделия'
        : {
            wardrobe: 'Шкафы',
            desk: 'Столы',
            chest: 'Комоды',
            night: 'Тумбы',
            shelf: 'Полки',
            wall: 'Настенные полки',
            dining: 'Столы',
            rack: 'Стеллажи',
          }[e.family],
    status: 'draft',
    description: '',
    photo: '',
    template,
    asset: '',
    variants: [],
    priceMode: 'fixed',
    price: null,
    cost: null,
    markup: 1,
    w: axis(e.w, 0),
    h: axis(e.h, 2),
    d: axis(e.d, 4),
    finishes: ['sand', 'ash', 'oak', 'walnut', 'graphite'],
    sections: e.n || 1,
    maxSections: 8,
    modes: e.options?.mode === 'slide' ? ['slide', 'swing', 'none'] : ['swing', 'slide', 'none'],
    drawers: 6,
    shelves: 12,
    mirror: true,
    light: true,
    rod: true,
    loft: true,
    extras: {},
    slots: [],
  }
}

export const sectionLabels = {
  hero: 'Первый экран',
  catalog: 'Каталог',
  categories: 'Категории',
  try: '3D-примерка',
  rooms: 'Комната',
  gallery: 'Галерея',
  benefits: 'Преимущества',
  story: 'Текст с изображением',
  steps: 'Этапы заказа',
  reviews: 'Отзывы',
  faq: 'Частые вопросы',
  form: 'Точный расчёт',
  contacts: 'Контакты',
  atelier: 'Авторская коллекция',
}
export type SectionKind = keyof typeof sectionLabels
export const validButtonLink = (v: string) =>
  !v ||
  (/^https:\/\/[^\s]+$/i.test(v) && URL.canParse(v) && !new URL(v).username && !new URL(v).password)
const graphic = z.object({
  symbol: z
    .enum(['box', 'plus', 'arrow', 'next', 'door', 'layout', 'phone', 'chat', 'image', 'check'])
    .optional(),
  file: asset.optional(),
  size: z.int().min(12).max(56).optional(),
  hidden: z.boolean().optional(),
})
export type Graphic = z.infer<typeof graphic>
const part = z.object({
  label: text.optional(),
  description: body.optional(),
  image: blockImage.optional(),
  icon: graphic.optional(),
})
export type BlockPart = z.infer<typeof part>
const sectionSchema = z.object({
  id: key,
  kind: z.enum(Object.keys(sectionLabels) as SectionKind[]),
  hidden: z.boolean(),
  showcase: z.boolean().optional(),
  parts: z
    .record(z.string().regex(/^[a-zA-Z][\w-]{0,71}$/), part)
    .refine((rows) => Object.keys(rows).length <= 640)
    .optional(),
  layout: z.enum(['classic', 'feature', 'compact']).optional(),
  look: z.enum(['plain', 'accent', 'split']),
  align: z.enum(['left', 'center', 'right']).optional(),
  reverse: z.boolean().optional(),
  background: hex.optional(),
  foreground: hex.optional(),
  accent: hex.optional(),
  shade: z.int().min(0).max(90).optional(),
  hideButton: z.boolean().optional(),
  outline: z.boolean().optional(),
  second: z
    .object({
      label: text,
      target: z.enum(['catalog', 'contacts', 'editor', 'form', 'phone']),
    })
    .optional(),
  title: text,
  subtitle: body,
  button: text,
  menu: text,
  media: blockImage,
  poster: blockImage,
  mode: z.enum(['photo', 'video', 'interactive']),
  noPhoto: z.boolean().optional(),
  products: z.array(key).max(150),
  entries: z
    .array(
      z.object({
        label: text,
        description: body,
        product: key.or(z.literal('')),
        image: blockImage,
        x: z.number().min(0).max(100),
        y: z.number().min(0).max(100),
      }),
    )
    .max(50),
  frames: z.array(z.object({ time: z.number().min(0).max(600), finish })).max(20),
  width: z.int().min(0).max(15000),
  finish: finish.optional(),
  variant: key.optional(),
  link: z.string().max(300).refine(validButtonLink, 'Нужна ссылка HTTPS'),
})
export type Block = z.infer<typeof sectionSchema>
export function partImages(b: Block) {
  return Object.values(b.parts || {}).flatMap((v) => [v.image || '', v.icon?.file || ''])
}
export function changePart(b: Block, key: string, patch: BlockPart): Partial<Block> {
  return { parts: { ...b.parts, [key]: { ...b.parts?.[key], ...patch } } }
}
// Older photo layouts didn't store the template photo. Respect explicit removal
// and product photos, but don't stretch the catalog's small 3D icon to fill a cover.
export function withCover(b: Block, products: PublicProduct[]) {
  if (b.kind !== 'hero' || b.mode !== 'photo' || !b.layout || b.media || b.noPhoto !== undefined)
    return b
  const product = products.find((p) => p.id === b.products[0]) || products[0]
  return product?.photo || product?.template === 'glb' ? b : { ...b, media: 'living' }
}
export function layoutColors(b: Block) {
  if (b.layout !== 'feature') return
  if (b.kind === 'hero' && b.mode !== 'interactive')
    return { background: '#f4f0e9', foreground: '#302e29' }
  if (b.kind === 'form') return { background: '#1f302f', foreground: '#ffffff' }
}
export function block(kind: SectionKind): Block {
  return {
    id: uid(),
    kind,
    title: sectionLabels[kind],
    hidden: false,
    look: 'plain',
    subtitle: '',
    button: '',
    menu: '',
    media: '',
    poster: '',
    mode: 'photo',
    products: [],
    entries: [],
    frames: [],
    width: 0,
    link: '',
  }
}
export const zoneSchema = z.object({
  id: key,
  city: text.min(1),
  region: text.min(1),
  exclude: z.boolean(),
})
export type Zone = z.infer<typeof zoneSchema>
export const zones: Zone[] = [
  ['ru-77-msk', 'Москва', 'Москва'],
  ['ru-78-spb', 'Санкт-Петербург', 'Санкт-Петербург'],
  ['ru-30-ast', 'Астрахань', 'Астраханская область'],
  ['ru-16-kzn', 'Казань', 'Татарстан'],
  ['ru-23-krd', 'Краснодар', 'Краснодарский край'],
  ['ru-66-ekb', 'Екатеринбург', 'Свердловская область'],
  ['ru-54-nsk', 'Новосибирск', 'Новосибирская область'],
  ['ru-61-rnd', 'Ростов-на-Дону', 'Ростовская область'],
  ['ru-50-push', 'Пушкино', 'Московская область'],
  ['ru-50-bal', 'Балашиха', 'Московская область'],
  ['ru-34-vol', 'Волгоград', 'Волгоградская область'],
  ['ru-47-kir', 'Кировск', 'Ленинградская область'],
  ['ru-51-kir', 'Кировск', 'Мурманская область'],
].map(([id, city, region]) => ({ id, city, region, exclude: false }))
export const tariffSchema = z
  .object({
    area: z.record(finish, z.number().positive().max(10000000)),
    rates: z.record(
      z.enum(Object.keys(rates) as (keyof typeof rates)[]),
      z.number().min(0).max(10000000),
    ),
  })
  .refine(
    (t) =>
      t.rates.thickness >= 1 &&
      t.rates.thickness <= 100 &&
      t.rates.back <= 10 &&
      t.rates.assembly >= 1 &&
      t.rates.assembly <= 10,
    'Проверьте толщину и коэффициенты',
  )
export const defaultLabels = {
  all: 'Все',
  search: 'Поиск по каталогу',
  nothing: 'По вашему запросу ничего не нашлось.',
  privacy: 'Конфиденциальность',
  privacyTitle: 'Политика конфиденциальности',
  open: 'Открыть двери',
  close: 'Закрыть двери',
  play: 'Смотреть видео',
  pause: 'Пауза',
  variant: 'Исполнение',
  width: 'Ширина',
  menu: 'Меню',
  rotate: 'Повернуть изделие',
  contact: 'Написать в чат',
  form: 'Выбрать изделие',
}
export type ShopLabel = keyof typeof defaultLabels
export function exampleProducts() {
  return ['swing', 'desk', 'chest'].map((template, index) => ({
    ...starter(template),
    status: 'available' as const,
    price: [48000, 18000, 24000][index],
  }))
}
export const launchSchema = z.enum(['site', 'widget', 'button', 'iframe', 'link', 'salon'])
export type Launch = z.infer<typeof launchSchema>
const widgetSchema = z.object({
  id: key,
  name: text.max(80),
  enabled: z.boolean(),
  blocks: z.array(sectionSchema).max(12),
})
export type WidgetDesign = z.infer<typeof widgetSchema>
export function newWidget(extended = false): WidgetDesign {
  const model: Block = {
    ...block('try'),
    mode: 'interactive',
    title: 'Примерьте мебель в 3D',
    subtitle: 'Посмотрите со всех сторон, выберите отделку и проверьте стоимость.',
    button: 'Настроить в 3D',
  }
  const steps = {
    ...block('steps'),
    title: 'Как заказать мебель',
    entries: ['Подберите размер и цвет', 'Настройте наполнение в 3D', 'Отправьте проект на расчёт'].map(
      (label) => ({ label, description: '', image: '', product: '', x: 50, y: 50 }),
    ),
  }
  return {
    id: uid(),
    name: extended ? 'Модель и шаги заказа' : 'Интерактивная модель',
    enabled: true,
    blocks: extended ? [model, steps] : [model],
  }
}
export function allBlocks(d: Draft) {
  return [...d.blocks, ...(d.widgets || []).flatMap((w) => w.blocks)]
}
const messenger = z
  .string()
  .max(150)
  .regex(/^(?:https:\/\/(?:t\.me\/[\w]{5,64}|wa\.me\/\d{10,15}))?$/)
export const draftSchema = z.object({
  launch: launchSchema.optional(),
  publishPage: z.boolean().optional(),
  widgets: z.array(widgetSchema).max(12).optional(),
  labels: z.partialRecord(z.enum(Object.keys(defaultLabels) as ShopLabel[]), text).optional(),
  name: text.max(90),
  phone: text.max(32),
  email: text,
  notify: text,
  timezone: text.refine((t) => {
    try {
      new Intl.DateTimeFormat('ru', { timeZone: t })
      return true
    } catch {
      return false
    }
  }, 'Укажите часовой пояс'),
  zones: z.array(zoneSchema).max(1000),
  address: text,
  logo: asset,
  icon: asset,
  accent: hex,
  paper: hex,
  ink: hex,
  font: z.enum(['Inter', 'Georgia', 'Arial']),
  title: text,
  description: body.max(380),
  cover: asset,
  footer: body,
  pages: z.array(z.object({ id: key, title: text, body: z.string().trim().max(30000) })).max(30),
  consent: z.string().trim().max(20000),
  privacy: z.string().trim().max(30000),
  blocks: z.array(sectionSchema).max(60),
  products: z.array(productSchema).max(300),
  tariff: tariffSchema.nullable(),
  included: z
    .array(z.enum(['assembly', 'delivery']))
    .max(2)
    .optional(),
  serviceTerms: text.optional(),
  responseTime: text.optional(),
  delivery: rubles,
  assembly: rubles,
  embeds: z
    .array(
      z
        .string()
        .max(255)
        .refine(
          (x) => URL.canParse(x) && new URL(x).protocol === 'https:' && new URL(x).origin === x,
          'Укажите точный адрес HTTPS без пути',
        ),
    )
    .max(20),
  experiment: z.enum(['off', 'form', 'configurator', 'split']),
  cta: text,
  headerIcon: graphic.optional(),
  contactCta: z.boolean().optional(),
  chat: messenger,
  secondChat: messenger.optional(),
})
export type Draft = z.infer<typeof draftSchema>
export function startingSite(name: string, notify: string, launch: Launch = 'site'): Draft {
  return {
    launch,
    publishPage: launch === 'site',
    widgets: launch === 'widget' ? [newWidget()] : [],
    name,
    phone: '',
    email: '',
    notify,
    timezone: 'Europe/Moscow',
    zones: [],
    address: '',
    logo: '',
    icon: '',
    accent: '#185fae',
    paper: '#ffffff',
    ink: '#202024',
    font: 'Inter',
    title: '',
    description: '',
    cover: '',
    footer: '',
    pages: [],
    consent: '',
    privacy: '',
    embeds: [],
    tariff: null,
    delivery: 0,
    assembly: 0,
    products: [],
    experiment: 'off',
    cta: 'Открыть в 3D',
    chat: '',
    blocks: [
      {
        ...block('hero'),
        title: 'Мебель по вашим размерам',
        subtitle: 'Выберите изделие, примерьте в комнате и узнайте предварительную стоимость.',
        button: 'Рассчитать в 3D',
        mode: 'interactive',
      },
      { ...block('catalog'), title: 'Выберите мебель', menu: 'Каталог' },
      { ...block('try'), title: 'Примерьте в 3D', menu: 'Примерка', look: 'split', mode: 'interactive' },
      {
        ...block('steps'),
        menu: 'Как заказать',
        title: 'От идеи до расчёта',
        entries: ['Выберите мебель', 'Уточните размеры и отделку', 'Отправьте проект на расчёт'].map(
          (label) => ({ label, description: '', image: '', product: '', x: 50, y: 50 }),
        ),
      },
      {
        ...block('form'),
        title: 'Обсудим ваш проект',
        button: 'Отправить на расчёт',
        look: 'accent',
      },
      { ...block('contacts'), menu: 'Контакты' },
    ],
  }
}
export type ModelMeta = {
  memory?: number
  parts?: number
  size: [number, number, number]
  slots: string[]
  triangles: number
  scale: number
  rot: [number, number, number]
  offset: number
  wall: boolean
  height: number
  originalSize: [number, number, number]
  bounds: [number, number, number, number, number, number]
}
export type PublicProduct = Omit<Product, 'cost' | 'markup'> & { base: number | null }
export type Showroom = Omit<Draft, 'notify' | 'tariff' | 'products'> & {
  products: PublicProduct[]
  models: Record<string, ModelMeta>
  grant?: string
  examples?: boolean
  release: number
  company: string
  slug: string
  theme: string
  accepting: boolean
  limited: boolean
  preview: boolean
}
export type QuoteLine = {
  id: string
  product: string
  sku: string
  name: string
  amount: number | null
  lines: { name: string; value: number }[]
  square: number
}
export type Quote = {
  items: QuoteLine[]
  partial: boolean
  total: number | null
  serviceTerms?: string
  pending?: ('delivery' | 'assembly')[]
  delivery: number
  assembly: number
  release: number
}
export const labelAmount = (n: number | null) =>
  n === null ? 'По запросу' : n.toLocaleString('ru-RU') + ' ₽'
export function contrast(a: string, b: string) {
  function luma(hex: string) {
    const c = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722
  }
  const x = luma(a),
    y = luma(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
export type { Finish }
