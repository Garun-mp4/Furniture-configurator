import { priceReview, approve } from './review'
import { supported, showcaseNames } from '../src/platform/showcase'
import { DB, ensure, decode, json, type Company } from './db'
import { obviousBadUrl, verifyLinks } from './links'
import { access, checkIdentity } from './access'
import {
  draftSchema,
  partImages,
  allBlocks,
  interiorUrl,
  exampleProducts,
  contrast,
  type Draft,
  type ModelMeta,
  type Block,
  type Showroom,
} from '../src/platform/schema'
import {
  checkProduct,
  productItem,
  checkProject,
  roomWith,
  dimension,
  type Models,
} from '../src/platform/products'
import { quote, priceLine, release, type Snapshot } from './pricing'
import { emailSchema, phoneSchema } from './identity'
import { member } from './identity'
import { token, uid, day } from './config'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

export function activeAssets(site: Draft) {
  const media = new Set([site.icon, site.logo, site.cover, site.headerIcon?.file || ''])
  for (const b of allBlocks(site))
    if (!b.hidden) {
      media.add(b.media)
      media.add(b.poster)
      for (const id of partImages(b)) media.add(id)
      for (const entry of b.entries) media.add(entry.image)
    }
  for (const p of site.products)
    if (p.status === 'available') {
      media.add(p.photo)
      for (const sample of p.samples ?? []) media.add(sample.photo)
      media.add(p.asset)
      for (const v of p.variants) if (v.enabled) media.add(v.asset)
    }
  return new Set([...media].filter((id) => id && !interiorUrl(id)))
}
export function storefrontDraft(site: Draft): Draft {
  const visible = (items: Block[]) =>
    items
      .filter((b) => !b.hidden)
      .map((b) => ({
        ...b,
        ...(b.hideButton ? { second: undefined, link: '', outline: false } : {}),
        entries: b.entries.filter((e) => e.label || e.image || e.product || e.description),
      }))
      .filter((b) => {
        if (['faq', 'reviews', 'benefits', 'steps', 'gallery'].includes(b.kind))
          return b.entries.length > 0
        return !!(
          b.title ||
          b.subtitle ||
          b.button ||
          b.second?.label ||
          b.media ||
          b.entries.length ||
          ['contacts', 'hero', 'catalog', 'categories', 'try', 'rooms', 'form', 'atelier'].includes(
            b.kind,
          )
        )
      })
  return {
    ...site,
    notify: '',
    ...(site.publishPage === false
      ? { pages: [], cover: '', description: '', title: '', footer: '', cta: site.cta || 'Открыть в 3D' }
      : {}),
    blocks: site.publishPage === false ? [] : visible(site.blocks),
    widgets: site.widgets?.filter((w) => w.enabled).map((w) => ({ ...w, blocks: visible(w.blocks) })),
    products: site.products
      .filter((p) => p.status === 'available')
      .map((p) => ({ ...p, variants: p.variants.filter((v) => v.enabled) })),
  }
}
export type Issue = { tab: string; message: string }
export function validateSite(
  db: DB,
  c: Company,
  draft = decode<Draft>(c.draft),
  production: string | null = null,
) {
  const errors: Issue[] = [],
    warnings: Issue[] = []
  const problem = (message: string, tab = 'setup') => errors.push({ tab, message })
  const owner = db.user(
    db.value<string>("SELECT user_id FROM members WHERE company=? AND role='owner'", c.id),
  )
  if (!owner.email_ok || !owner.phone_key) problem('Подтвердите почту и телефон владельца', 'account')
  if (!c.paid_once && ['pending', 'denied'].includes(c.review))
    problem('Дождитесь решения по праву на тест или отправьте пояснение', 'team')
  if (!access(db, c).publish) problem('Публикация ограничена. Проверьте доступ', 'billing')
  if (!draft.name) problem('Укажите название бизнеса')
  if (!emailSchema.safeParse(draft.email).success || !phoneSchema.safeParse(draft.phone).success)
    problem('Заполните телефон и email для покупателей')
  if (
    !emailSchema.safeParse(draft.notify).success ||
    !db.one(
      'SELECT users.id FROM users JOIN members ON members.user_id=users.id WHERE members.company=? AND users.email=? AND users.email_ok=1',
      c.id,
      draft.notify.toLowerCase(),
    )
  )
    problem('Получателем уведомлений должен быть сотрудник с подтверждённым email')
  if (!draft.zones.some((x) => !x.exclude)) problem('Укажите зону обслуживания')
  if (new Set(draft.zones.map((z) => z.id)).size !== draft.zones.length)
    problem('Повторяются территории. Исключения задаются отдельно.')
  if (!draft.consent || !draft.privacy)
    problem('Добавьте согласие на обработку данных и политику конфиденциальности')
  if (!db.terms(c.policy).price)
    problem('Владелец платформы ещё не опубликовал условия продолжения', 'billing')
  const zoneNames = draft.zones.map((z) =>
    (z.city.toLocaleLowerCase('ru') + '|' + z.region.toLocaleLowerCase('ru'))
      .replace(/ё/g, 'е')
      .replace(/\s+/gu, ' '),
  )
  if (new Set(zoneNames).size !== zoneNames.length)
    problem('Один и тот же город и регион добавлены дважды. Уточните зону.')
  for (const p of draft.products.filter((p) => p.status === 'available'))
    if (p.variants.length && !p.variants.some((v) => v.enabled))
      problem(p.sku + ' · нет доступных вариантов', 'catalog')
  const site = storefrontDraft(draft)
  const models: Models = {}
  const assets = db.all<{
    id: string
    kind: string
    meta: string
    state: string
    confirmed: number
    archived: number
  }>(
    'SELECT id,kind,meta,state,confirmed,archived FROM assets WHERE company=? AND (production IS NULL OR production=?)',
    c.id,
    production,
  )
  for (const id of activeAssets(site)) {
    const row = assets.find((a) => a.id === id && !a.archived && a.state === 'ready')
    if (!row) problem('Файл недоступен. Замените вложение ' + id.slice(0, 8), 'media')
    else if (row.kind === 'glb') {
      if (!row.confirmed) problem('Подтвердите размеры модели ' + id.slice(0, 8), 'media')
      models[id] = decode<ModelMeta>(row.meta)
    }
  }
  const image = (id: string) =>
    !id || !!interiorUrl(id) || assets.some((a) => a.id === id && a.kind === 'image')
  if (
    ![
      site.logo,
      site.icon,
      site.cover,
      site.headerIcon?.file || '',
      ...site.products.flatMap((p) => [p.photo, ...(p.samples ?? []).map((x) => x.photo)]),
    ].every(image)
  )
    problem('Для логотипа, обложек и фото выберите изображения', 'site')
  if (site.chat && site.secondChat && new URL(site.chat).hostname === new URL(site.secondChat).hostname)
    problem('Укажите разные мессенджеры или оставьте одну ссылку', 'setup')
  const snapshot: Snapshot = { site, models, theme: c.theme }
  if (!site.products.length)
    problem('Добавьте хотя бы одно доступное изделие с проверенной ценой', 'catalog')
  const sku = new Set<string>()
  let priced = false
  for (const p of site.products) {
    for (const name of [p.sku, ...p.variants.map((v) => v.sku)]) {
      const k = name.toUpperCase()
      if (sku.has(k)) problem('Повтор артикула ' + name, 'catalog')
      sku.add(k)
    }
    try {
      checkProduct(p, models)
      for (const v of p.variants.length ? p.variants : [undefined]) {
        if (priceLine(productItem(p, models, v?.id), p, snapshot).amount !== null) priced = true
      }
    } catch (e) {
      problem(
        (p.name || p.sku) + ' · ' + (e instanceof Error ? e.message : 'Проверьте параметры'),
        'catalog',
      )
    }
  }
  if (site.products.length && !priced)
    problem('Хотя бы одному товару нужна рассчитанная цена', 'catalog')
  if (site.publishPage !== false && !site.blocks.length) problem('Добавьте видимый блок', 'site')
  if (site.pages.some((p) => !p.title || !p.body || p.id === 'privacy'))
    problem('Укажите название и текст каждой страницы. Адрес privacy зарезервирован.', 'site')
  if (site.cta.length > 36 || Object.values(site.labels || {}).some((v) => v && v.length > 65))
    warnings.push({ tab: 'site', message: 'Сократите длинные подписи в шапке или подсказках.' })
  if (!site.cta) problem('Заполните подпись главной кнопки', 'site')
  if (contrast(site.paper, site.ink) < 4.5 || contrast(site.accent, '#ffffff') < 4.5)
    warnings.push({ tab: 'site', message: 'Малый контраст. Рекомендуется не меньше 4,5 к 1.' })
  for (const { blocks, widget } of [
    { blocks: site.blocks, widget: '' },
    ...(site.widgets || []).map((w) => ({ blocks: w.blocks, widget: w.name || 'Виджет' })),
  ]) {
    if (widget && !blocks.length)
      problem(widget + ' · добавьте видимый блок или выключите виджет', 'domains')
    for (const b of blocks) {
      const issue = (s: string) =>
        problem(
          (widget ? widget + ' · ' : '') + (b.title || b.kind) + ' · ' + s,
          widget ? 'domains' : 'site',
        )
      if (b.showcase) {
        if (widget || !Object.hasOwn(showcaseNames, b.kind)) issue('Этот макет доступен только на сайте')
        if (!supported(b, site.products))
          issue('Состав сцены изменился. Восстановите товары в настройках блока.')
      }
      if (widget && b.kind === 'rooms') issue('Выберите комнату при подключении полного редактора')
      if (b.kind === 'atelier' && c.theme !== 'atelier') issue('Авторская тема не назначена')
      if (b.second) {
        const { label, target } = b.second
        if (!label) issue('Подпишите вторую кнопку или уберите её')
        if (
          (target === 'catalog' || target === 'contacts') &&
          !blocks.some((x) => x.kind === target || (target === 'catalog' && x.kind === 'categories'))
        )
          issue(
            target === 'catalog'
              ? 'Для второй кнопки добавьте каталог или измените действие'
              : 'Для второй кнопки добавьте контакты или измените действие',
          )
      }
      if (b.button.length > 36 || (b.second?.label.length ?? 0) > 36 || b.menu.length > 20)
        warnings.push({ message: 'Сократите подпись в блоке «' + b.title + '»', tab: 'site' })
      for (const id of [...b.products, ...b.entries.map((x) => x.product).filter(Boolean)]) {
        if (!site.products.some((p) => p.id === id)) issue('Товар недоступен. Выберите замену.')
      }
      if (![b.poster, ...partImages(b), ...b.entries.map((e) => e.image)].every(image))
        issue('Постер и карточки должны быть изображениями')
      if (b.media && (b.kind !== 'hero' || b.mode === 'photo') && !image(b.media))
        issue('Выберите фотографию')
      if (b.kind === 'hero' && b.mode === 'interactive' && b.media)
        issue('Интерактивная модель добавляется через каталог')
      if (
        b.kind === 'gallery' &&
        !b.showcase &&
        b.entries.some((e) => !e.image || (!e.product && !interiorUrl(e.image)))
      )
        issue('Укажите фотографию и изделие для каждой работы')
      if (['faq', 'reviews'].includes(b.kind) && b.entries.some((e) => !e.label || !e.description))
        issue('Карточки должны содержать заголовок и текст')
      if (b.kind === 'rooms' && b.entries.some((e) => !b.products.includes(e.product) || !b.media))
        issue('Метки требуют фото и товара из состава комнаты')
      const p = site.products.find((p) => p.id === b.products[0]) || site.products[0]
      if (b.mode === 'video') {
        if (
          b.kind !== 'hero' ||
          (b.frames.length &&
            (b.frames[0].time !== 0 || p?.variants.find((v) => v.id === b.variant)?.finish))
        )
          issue('Первый кадр должен начинаться с нуля, у изделия нужен выбор отделки')
        if (!b.media || !assets.some((a) => a.id === b.media && a.kind === 'video') || !b.poster)
          issue('Добавьте видео и постер')
        const video = assets.find((a) => a.id === b.media)
        const seconds = video ? decode<{ duration: number }>(video.meta).duration : 0
        if (
          b.frames.some(
            (f, i) =>
              !p?.finishes.includes(f.finish) ||
              f.time >= seconds ||
              (i > 0 && f.time <= b.frames[i - 1].time),
          )
        )
          issue('Проверьте порядок и время кадров, доступность отделок')
      }
      if (b.kind === 'rooms') {
        if (!b.products.length) issue('Укажите состав комнаты')
        else
          try {
            const items = b.products.map((id) =>
              productItem(
                site.products.find((o) => o.id === id)!,
                models,
              ),
            )
            const room = roomWith({ company: c.id, release: 0 } as Showroom, items)
            checkProject(room, c.id, site.products, models)
          } catch {
            issue('Проверьте состав и размещение мебели')
          }
      }
      if (b.finish && !p?.finishes.includes(b.finish)) issue('Выберите доступную отделку')
      if (b.variant && !p?.variants.some((v) => v.id === b.variant)) issue('Выберите доступный вариант')
      if (b.width && p)
        try {
          const dim = dimension(p, 'w', b.variant)
          if (
            p.template === 'glb' ||
            b.width < dim.min ||
            b.width > dim.max ||
            (b.width - dim.min) % dim.step !== 0
          )
            issue('Проверьте стартовую ширину')
        } catch {
          issue('Выберите доступный размер варианта')
        }
      if (
        b.kind === 'hero' &&
        b.mode === 'video' &&
        b.frames.length &&
        p?.template === 'glb' &&
        b.frames.some((f) => !p.slots.some((s) => s.finishes.includes(f.finish)))
      )
        issue('Для кадров нужны соответствующие материалы модели')
      if (b.link) {
        const u = new URL(b.link)
        if (obviousBadUrl(u)) issue('Укажите публичный HTTPS-адрес')
        if (u.host === db.cfg.url.host) {
          const root = '/s/' + c.slug
          const part = u.pathname.slice(root.length).replace(/\/$/, '')
          if (
            !u.pathname.startsWith(root) ||
            !['', '/edit', '/privacy', '/form', ...site.pages.map((p) => '/page/' + p.id)].includes(part)
          )
            issue('Проверьте ссылку на витрину')
        }
      }
    }
  }
  return { errors, warnings, snapshot }
}
const bookSchema = draftSchema.pick({
  products: true,
  tariff: true,
  delivery: true,
  assembly: true,
  included: true,
  serviceTerms: true,
})
const book = (d: Draft) => ({
  products: d.products,
  tariff: d.tariff,
  included: d.included,
  serviceTerms: d.serviceTerms,
  delivery: d.delivery,
  assembly: d.assembly,
})
function rememberBook(db: DB, c: Company, user: string, prior: Draft, draft: Draft) {
  if (json(book(prior)) === json(book(draft))) return
  const store = (d: Draft, rev: number, actor: string, created: number) =>
    db.run(
      'INSERT INTO catalogs(company,actor,created,revision,snapshot) VALUES(?,?,?,?,?)',
      c.id,
      actor,
      created,
      rev,
      json(book(d)),
    )
  if (!db.one('SELECT 1 FROM catalogs WHERE company=?', c.id))
    store(prior, c.revision, 'system', c.updated)
  store(draft, c.revision + 1, user, db.now)
  const changes = draft.products.flatMap((p) => {
    const old = prior.products.find((a) => a.id === p.id)
    return json(old) === json(p)
      ? []
      : [{ product: p.id, sku: p.sku, from: old?.price, to: p.price, status: p.status }]
  })
  const removed = prior.products
    .filter((p) => !draft.products.some((o) => o.id === p.id))
    .map((p) => p.sku)
  db.audit(c.id, user, 'catalog.edit', String(c.revision + 1), 'Сохранение каталога', {
    delta: changes,
    removed,
    tariff: json(prior.tariff) !== json(draft.tariff),
    delivery: prior.delivery !== draft.delivery,
    assembly: prior.assembly !== draft.assembly,
  })
}
export function saveDraft(db: DB, c: Company, user: string, draft: Draft, revision: number) {
  ensure(
    new Set(draft.products.map((p) => p.id)).size === draft.products.length,
    'Повтор идентификатора изделия',
  )
  ensure(new Set(allBlocks(draft).map((b) => b.id)).size === allBlocks(draft).length, 'Повтор блока')
  ensure(
    new Set(draft.widgets?.map((w) => w.id)).size === (draft.widgets?.length || 0),
    'Повтор виджета',
  )
  ensure(new Set(draft.pages.map((b) => b.id)).size === draft.pages.length, 'Повтор страницы')
  ensure(
    allBlocks(draft).every((b) => b.kind !== 'atelier' || c.theme === 'atelier'),
    'Авторская секция недоступна',
    403,
  )
  const prior = decode<Draft>(c.draft)
  if (!access(db, c).edit) {
    const fixed = (data: Draft) =>
      draftSchema.parse({
        ...data,
        phone: '',
        email: '',
        address: '',
        chat: '',
        secondChat: undefined,
        notify: '',
      })
    ensure(
      json(fixed(prior)) === json(fixed(draft)),
      'Доступно изменение контактов. Для остальных правок продлите подписку.',
      423,
    )
  }
  ensure(
    c.revision === revision,
    'Черновик изменён в другой вкладке. Скачайте свои изменения перед обновлением.',
    409,
  )
  ensure(
    db.run(
      'UPDATE companies SET draft=?,name=?,revision=revision+1,updated=? WHERE id=? AND revision=?',
      json(draft),
      draft.name || c.name,
      db.now,
      c.id,
      revision,
    ).changes,
    'Черновик изменён в другой вкладке. Скачайте свои изменения перед обновлением.',
    409,
  )
  rememberBook(db, c, user, prior, draft)
  return { revision: revision + 1 }
}
export function publish(
  db: DB,
  c: Company,
  actor: string,
  snapshot: Snapshot,
  source: number | null = null,
  contactsOnly = false,
) {
  const id = Number(
    db.run(
      'INSERT INTO releases(company,created,actor,snapshot,source) VALUES(?,?,?,?,?)',
      c.id,
      db.now,
      actor,
      json(snapshot),
      source,
    ).lastInsertRowid,
  )
  db.run('UPDATE companies SET published=?,updated=? WHERE id=?', id, db.now, c.id)
  if (!source && !contactsOnly) {
    const approvals = db.all<{
      id: string
      type: string
      base: number
      product: string
      delivery: string
    }>("SELECT id,type,base,product,delivery FROM orders WHERE company=? AND status='approved'", c.id)
    for (const order of approvals) {
      const delivery = db.value<string>(
        'SELECT payload FROM deliveries WHERE company=? AND order_id=? AND id=?',
        c.id,
        order.id,
        Number(order.delivery),
      )
      if (!delivery) continue
      const result = decode<{
        theme?: string
        style?: Partial<Draft>
        template?: string
        asset?: string
      }>(delivery)
      const inSite =
        order.type === 'model'
          ? snapshot.site.products.some(
              (p) =>
                p.id === order.product &&
                p.template === result.template &&
                p.asset === (result.asset || ''),
            )
          : snapshot.site.publishPage !== false &&
            c.revision >= order.base &&
            snapshot.theme === result.theme &&
            result.style &&
            json(storefrontDraft({ ...snapshot.site, ...result.style }).blocks) ===
              json(snapshot.site.blocks)
      if (!inSite) continue
      db.run(
        "UPDATE orders SET status='done',seq=seq+1,updated=?,publication=? WHERE id=? AND company=?",
        db.now,
        id,
        order.id,
        c.id,
      )
      db.run(
        "INSERT INTO order_history(company,order_id,created,actor,status,message,version) VALUES(?,?,?,'business','done',?,?)",
        c.id,
        order.id,
        db.now,
        'Публикация № ' + id,
        Number(order.delivery),
      )
      db.audit(c.id, actor, 'production.publish', order.id, 'Публикация согласованного результата', {
        id,
      })
    }
  }
  db.audit(c.id, actor, source ? 'site.rollback' : 'site.publish', String(id), 'Публикация версии', {
    previous: c.published,
    source,
  })
  return id
}
export function link(
  db: DB,
  c: Company,
  kind: 'preview' | 'project' | 'offer',
  target: string,
  days = 3,
) {
  const raw = token(),
    id = uid(),
    expires = db.now + days * day
  db.run(
    'INSERT INTO links VALUES(?,?,?,?,?,?,?,NULL)',
    id,
    c.id,
    db.hash('link', raw),
    kind,
    target,
    db.now,
    expires,
  )
  return {
    id,
    expires,
    url:
      db.cfg.url.origin +
      (kind === 'preview' ? '/preview' : kind === 'offer' ? '/project?offer=1' : '/project') +
      '#' +
      raw,
  }
}
export function resolveLink(db: DB, raw: string, kind: 'preview' | 'project' | 'offer') {
  const row = db.one<{ id: string; company: string; target: string; created: number; expires: number }>(
    'SELECT id,company,target,created,expires FROM links WHERE token=? AND kind=? AND expires>? AND revoked IS NULL',
    db.hash('link', raw),
    kind,
    db.now,
  )
  ensure(row, 'Срок ссылки истёк или доступ отозван', 410)
  const c = db.company(row.company)
  ensure(!c.blocked, 'Доступ приостановлен', 403)
  return { row, c }
}
const path = '/api/team/:company'
export function siteRoutes(app: FastifyInstance, db: DB) {
  app.get(path + '/rehearsal', async (req) => {
    const { c } = member(db, req)
    const row = db.one('SELECT * FROM rehearsals WHERE company=?', c.id)
    return row ? { ...row, payload: decode(row.payload) } : null
  })
  app.post(path + '/rehearsal', async (req) => {
    const { step, id, revision } = z
      .object({ step: z.enum(['price', 'sent', 'opened']), id: z.string(), revision: z.int() })
      .parse(req.body)
    const { c, user } = member(db, req, step === 'opened' ? ['owner', 'manager'] : ['owner', 'editor'])
    ensure(access(db, c).edit && revision === c.revision, 'Обновите черновик или проверьте доступ', 409)
    const draft = decode<Draft>(c.draft)
    const p = draft.products.find((row) => row.id === id)
    ensure(p && p.status !== 'archive' && p.priceMode !== 'request', 'Нужно изделие с ценой')
    const product = { ...p, status: 'available' as const }
    const { snapshot } = validateSite(db, c, { ...draft, products: [product] })
    checkProduct(product, snapshot.models)
    const current = db.one('SELECT * FROM rehearsals WHERE company=?', c.id)
    const fingerprint = db.hash(
      'practice:' + c.id,
      json([
        product,
        draft.tariff,
        draft.delivery,
        draft.assembly,
        draft.included,
        draft.serviceTerms,
        snapshot.models,
      ]),
    )
    const old = current && JSON.parse(current.payload)
    if (step !== 'price') {
      ensure(
        current?.step === (step === 'sent' ? 'price' : 'sent') && old?.fingerprint === fingerprint,
        'Каталог изменился. Проверьте цену ещё раз.',
        409,
      )
      db.run(
        'UPDATE rehearsals SET step=?,actor=?,created=? WHERE company=?',
        step,
        user.id,
        db.now,
        c.id,
      )
    } else {
      const project = roomWith({ company: c.id, release: 0 } as Showroom, [
        productItem(product, snapshot.models),
      ])
      const payload = json({ id, project, quote: quote(project, snapshot, 0), fingerprint })
      db.run('INSERT OR REPLACE INTO rehearsals VALUES(?,?,?,?,?)', c.id, user.id, db.now, step, payload)
    }
    return { ok: true }
  })
  app.get(path + '/catalogs', async (req) => {
    const { c } = member(db, req, ['owner', 'editor'])
    const { before } = z
      .object({ before: z.coerce.number().int().positive().optional() })
      .parse(req.query)
    return db.all(
      `SELECT revision,created,json_array_length(snapshot,'$.products') AS products FROM catalogs WHERE company=? AND revision<? ORDER BY revision DESC LIMIT 50`,
      c.id,
      before || c.revision + 1,
    )
  })
  const readBook = (c: Company, version: number) => {
    const data = db.value<string>(
      'SELECT snapshot FROM catalogs WHERE company=? AND revision=?',
      c.id,
      version,
    )
    ensure(data, 'Версия прайса не найдена', 404)
    return bookSchema.parse(decode(data))
  }
  app.get(path + '/catalogs/:version', async (req) => {
    const { c } = member(db, req, ['owner', 'editor'])
    return readBook(
      c,
      z.object({ version: z.coerce.number().int().positive() }).parse(req.params).version,
    )
  })
  app.post(path + '/catalogs/restore', async (req) => {
    const { c, user } = member(db, req, ['owner', 'editor'])
    const { revision, version } = z
      .object({ revision: z.int(), version: z.int(), confirm: z.literal(true) })
      .parse(req.body)
    ensure(access(db, c).edit, 'Для восстановления прайса нужен доступ к изменениям', 423)
    return db.tx(() => {
      const old = readBook(c, version)
      const saved = saveDraft(db, c, user.id, { ...decode<Draft>(c.draft), ...old }, revision)
      db.audit(
        c.id,
        user.id,
        'catalog.restore',
        String(version),
        'Версия каталога возвращена в черновик',
        saved,
      )
      return saved
    })
  })
  app.get(path + '/assets', async (req) => {
    const { c } = member(db, req, ['owner', 'editor'])
    return db
      .all(
        'SELECT id,name,kind,created,state,bytes,meta,error,previous,archived,confirmed,progress FROM assets WHERE company=? AND production IS NULL ORDER BY created DESC',
        c.id,
      )
      .map((a) => ({ ...a, meta: JSON.parse(a.meta) }))
  })
  app.post(path + '/price-test', async (req) => {
    const { c } = member(db, req, ['owner', 'editor'])
    const { id } = z.object({ id: z.string() }).parse(req.body)
    const draft = decode<Draft>(c.draft)
    const selected = draft.products.find((p) => p.id === id)
    ensure(selected, 'Товар не найден', 404)
    const product = { ...selected, status: 'available' as const }
    const { snapshot } = validateSite(db, c, { ...draft, products: [product] })
    checkProduct(product, snapshot.models)
    const item = productItem(product, snapshot.models)
    const items = [item]
    if (product.template !== 'glb' && !product.variants.length) {
      for (const width of [
        product.w.min,
        product.w.min + Math.floor((product.w.max - product.w.min) / product.w.step) * product.w.step,
      ]) {
        if (width !== item.w)
          items.push(
            productItem({ ...product, sections: 1, w: { ...product.w, value: width } }, snapshot.models),
          )
      }
    } else
      for (const v of product.variants.filter((v) => v.enabled).slice(1))
        items.push(productItem(product, snapshot.models, v.id))
    return items.map((o) => ({ dimensions: [o.w, o.h, o.d], ...priceLine(o, product, snapshot) }))
  })
  app.put(path + '/draft', async (req) => {
    const { c, user } = member(db, req, ['owner', 'editor'])
    const { draft, revision } = z.object({ draft: draftSchema, revision: z.int() }).parse(req.body)
    return db.tx(() => saveDraft(db, c, user.id, draft, revision))
  })
  app.post(path + '/site', async (req) => {
    const { action, revision, source, days, previewTarget, confirmations } = z
      .object({
        confirmations: z.array(z.string().max(100)).max(300).default([]),
        action: z.enum([
          'review',
          'validate',
          'preview',
          'publish',
          'rollback',
          'unpublish',
          'contacts',
        ]),
        revision: z.int(),
        source: z.int().optional(),
        previewTarget: z
          .string()
          .max(80)
          .regex(/^(?:site|editor|(?:widget|room)-[A-Za-z0-9_-]+)$/)
          .optional(),
        days: z.int().min(1).max(14).default(3),
      })
      .parse(req.body)
    const { c, user } = member(
      db,
      req,
      ['validate', 'preview'].includes(action) ? ['owner', 'editor'] : ['owner'],
    )
    ensure(revision === c.revision, 'Обновите черновик', 409)
    if (action === 'unpublish') {
      db.tx(() => {
        db.run('UPDATE companies SET published=NULL WHERE id=?', c.id)
        db.audit(c.id, user.id, 'site.hide', c.id, 'Снятие с публикации')
      })
      return { ok: true }
    }
    const draft = decode<Draft>(c.draft)
    if (action === 'contacts') {
      const prev = release(db, c)
      ensure(
        emailSchema.safeParse(draft.email).success && phoneSchema.safeParse(draft.phone).success,
        'Проверьте контакты',
      )
      Object.assign(prev.site, {
        email: draft.email,
        phone: draft.phone,
        address: draft.address,
        chat: draft.chat,
        secondChat: draft.secondChat,
      })
      return { id: db.tx(() => publish(db, c, user.id, prev, null, true)) }
    }
    if (action === 'publish' || action === 'rollback') db.tx(() => checkIdentity(db, c))
    const current = db.company(c.id)
    const view = action === 'preview' ? previewTarget : undefined
    const examples = !!view && !draft.products.some((p) => p.status === 'available')
    const room = view?.startsWith('room-')
    const subset = view
      ? {
          ...draft,
          publishPage: view === 'site' || room,
          blocks: room
            ? draft.blocks.filter((b) => b.kind === 'rooms' && !b.hidden && 'room-' + b.id === view)
            : draft.blocks,
          products: examples ? exampleProducts() : draft.products,
          widgets: (draft.widgets || [])
            .filter((w) => 'widget-' + w.id === view)
            .map((w) => ({ ...w, enabled: true })),
        }
      : draft
    if (view?.startsWith('widget-')) ensure(subset.widgets?.length, 'Виджет не найден', 404)
    if (room) ensure(subset.blocks.length, 'Комната больше недоступна в черновике', 404)
    const { errors, warnings, snapshot } = validateSite(db, current, subset)
    if (action === 'review') {
      const target = source ? release(db, c, source) : snapshot
      const problems = source
        ? validateSite(db, c, { ...target.site, notify: draft.notify }).errors
        : errors
      ensure(!problems.length, problems[0]?.message || 'Проверьте каталог', 422, problems)
      return priceReview(db, c, target)
    }
    if (examples) snapshot.examples = true
    if (action === 'validate' || action === 'publish' || action === 'rollback') {
      const toCheck = action === 'rollback' && source ? release(db, c, source).site : snapshot.site
      if ((!errors.length || action === 'rollback') && allBlocks(toCheck).some((b) => b.link)) {
        const external = await verifyLinks(db, c.id, toCheck)
        const latest = member(db, req, action === 'validate' ? ['owner', 'editor'] : ['owner']).c
        ensure(
          latest.revision === revision && latest.published === c.published,
          'Сайт изменился. Обновите страницу.',
          409,
        )
        if (action !== 'validate') {
          const fresh = validateSite(db, latest, { ...toCheck, notify: draft.notify }).errors
          ensure(!fresh.length, fresh[0]?.message || 'Проверьте настройки', 422, fresh)
          ensure(
            !external.errors.length,
            external.errors[0]?.message || 'Проверьте ссылки',
            422,
            external.errors,
          )
        }
        errors.push(...external.errors)
        warnings.push(...external.warnings)
      }
    }
    if (action === 'validate') return { errors, warnings }
    if (action === 'preview') {
      const technical = errors.filter((e) => ['site', 'media', 'catalog', 'domains'].includes(e.tab))
      ensure(!technical.length, technical[0]?.message || 'Проверьте витрину', 422, technical)
      return link(db, c, 'preview', json(snapshot), days)
    }
    if (action === 'rollback') {
      ensure(source && access(db, c).publish, 'Откат недоступен', 403)
      const prev = release(db, c, source)
      ensure(prev.theme === 'forma' || prev.theme === c.theme, 'Тема недоступна')
      const problems = validateSite(db, current, { ...prev.site, notify: draft.notify }).errors
      ensure(!problems.length, problems[0]?.message || 'Устаревшая версия', 422, problems)
      approve(db, c, prev, confirmations)
      return { id: db.tx(() => publish(db, c, user.id, prev, source)) }
    }
    ensure(!errors.length, errors[0]?.message || 'Не удалось опубликовать', 422, errors)
    approve(db, c, snapshot, confirmations)
    return { id: db.tx(() => publish(db, c, user.id, snapshot)) }
  })
  app.post(path + '/revoke', async (req) => {
    const { c, user, role } = member(db, req)
    const { id } = z.object({ id: z.string() }).parse(req.body)
    const kind = db.value<string>('SELECT kind FROM links WHERE company=? AND id=?', c.id, id)
    ensure(
      kind && (role === 'owner' || (kind === 'preview' ? role === 'editor' : role === 'manager')),
      'Нет прав',
      403,
    )
    db.run('UPDATE links SET revoked=? WHERE id=? AND company=?', db.now, id, c.id)
    db.audit(c.id, user.id, 'link.revoke', id, 'Отзыв ссылки')
    return { ok: true }
  })
}
