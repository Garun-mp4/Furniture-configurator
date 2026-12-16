import { z } from 'zod'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { DB, ensure, decode, json, type Company } from './db'
import { operator, member, idSchema } from './identity'
import { day, hour, uid } from './config'
import { access } from './access'
import { notify } from './jobs'
import { queueUpload, assetAction, assetInput, sendMedia, fileParams, maxUpload } from './assets'
import { activeAssets, saveDraft, validateSite, link } from './sites'
import { startingSite, starter, draftSchema, type Draft, type Product } from '../src/platform/schema'
import { catalog } from '../src/core/catalog'
import {
  services,
  orderStates,
  ongoing,
  type Order,
  type ServiceFile,
  type ServiceEvent,
  type OrderState,
} from '../src/platform/orderState'

type Row = Omit<Order, 'history' | 'files' | 'version'> & {
  files: string
  preview: string | null
  link_id: string | null
  delivery: string | null
}
type Delivery = { base: number; payload: string; id: number; status: string }
const actor = 'operator'
const nameSchema = z.string().trim().min(2).max(120)
const request = z.object({
  type: z.enum(['design', 'model']),
  brief: z.string().trim().min(15).max(5000),
  files: z.array(idSchema).max(15),
  accept: z.literal(true),
})
const op = z.object({
  action: z.enum(['offer', 'reject', 'start', 'deliver']),
  seq: z.int(),
  reason: z.string().trim().min(3).max(500),
  confirm: z.literal(true),
  price: z.int().min(100).max(100_000_000).optional(),
  due: z.int().optional(),
  version: z.int().optional(),
})
const customer = z.object({
  action: z.enum(['cancel', 'agree', 'revise', 'approve', 'link']),
  seq: z.int(),
  feedback: z.string().trim().max(1200).default(''),
  confirm: z.literal(true),
  version: z.int().optional(),
})
const themeSchema = z.enum(['forma', 'atelier'])
// Only presentation fields are writable by a commissioned designer.
export const designFields = draftSchema.pick({
  name: true,
  labels: true,
  logo: true,
  icon: true,
  accent: true,
  paper: true,
  ink: true,
  font: true,
  title: true,
  description: true,
  cover: true,
  footer: true,
  pages: true,
  blocks: true,
  cta: true,
})
const resultSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('design'), theme: themeSchema, style: designFields }),
  z.object({
    type: z.literal('model'),
    template: z.string().refine((k) => k === 'glb' || Object.hasOwn(catalog, k)),
    asset: idSchema.optional(),
    name: nameSchema,
  }),
])
type Result = z.infer<typeof resultSchema>
const params = z.object({ order: idSchema })
const manual = (db: DB, req: FastifyRequest, company?: string) => {
  const { order } = params.parse(req.params)
  const row = db.one<Row>(
    "SELECT * FROM orders WHERE id=? AND type IN ('design','model') AND (? IS NULL OR company=?)",
    order,
    company || null,
    company || null,
  )
  ensure(row, 'Заказ не найден', 404)
  return row
}
const next = (db: DB, row: Row, seq: number) => {
  ensure(row.seq === seq, 'Заказ обновился. Проверьте актуальные условия.', 409)
  const c = db.company(row.company)
  ensure(!c.blocked, 'Доступ компании ограничен', 423)
  return c
}
function filesFor(db: DB, row: Row) {
  const files = decode<string[]>(row.files)
  return files
    .map((id) =>
      db.one<ServiceFile>(
        'SELECT id,kind,name FROM assets WHERE company=? AND id=? AND production IS NULL',
        row.company,
        id,
      ),
    )
    .filter((v): v is ServiceFile => !!v)
}
function describe(db: DB, row: Row, platform = false): Order {
  const { preview, link_id, delivery, files, brief, ...data } = row
  const history = db.all<ServiceEvent>(
    'SELECT created,status,actor,message,price,due,version FROM order_history WHERE company=? AND order_id=? ORDER BY id DESC',
    row.company,
    row.id,
  )
  const expires = link_id
    ? db.value(
        'SELECT expires FROM links WHERE id=? AND company=? AND revoked IS NULL AND expires>?',
        link_id,
        row.company,
        db.now,
      )
    : undefined
  const url =
    expires && preview && row.status === 'review'
      ? db.open<string>(preview, 'preview:' + row.id)
      : undefined
  return {
    ...data,
    brief: db.open(brief, 'order:' + row.id),
    files: filesFor(db, row),
    history,
    expires,
    url,
    version: row.status === 'review' || platform ? Number(delivery) || undefined : undefined,
  }
}
function record(db: DB, row: Row, who: string, status: OrderState, message: string, version?: number) {
  const by = who === 'operator' || who === 'system' ? who : 'business'
  db.run(
    'UPDATE orders SET status=?,feedback=?,updated=?,seq=seq+1 WHERE id=? AND company=?',
    status,
    message,
    db.now,
    row.id,
    row.company,
  )
  db.run(
    'INSERT INTO order_history(company,order_id,created,actor,status,message,price,due,version) VALUES(?,?,?,?,?,?,?,?,?)',
    row.company,
    row.id,
    db.now,
    by,
    status,
    message,
    row.price,
    row.due,
    version || null,
  )
  db.audit(
    row.company,
    who,
    'production.' + status,
    row.id,
    by === 'operator' ? message : orderStates[status],
    { from: row.status, version, price: row.price, due: row.due },
  )
  const title = services[row.type] + ' · ' + orderStates[status]
  if (by === 'operator')
    notify(
      db,
      row.company,
      title,
      'Проверьте заказ № ' + row.id.slice(0, 8) + ' в разделе «Услуги».',
      'services',
      true,
    )
  else db.notice(null, title, 'Заказ № ' + row.id.slice(0, 8), 'production')
}
function revoke(db: DB, row: Row) {
  db.run(
    'UPDATE links SET revoked=? WHERE company=? AND revoked IS NULL AND id IN (SELECT link FROM deliveries WHERE company=? AND order_id=?)',
    db.now,
    row.company,
    row.company,
    row.id,
  )
  if (row.link_id)
    db.run(
      'UPDATE links SET revoked=? WHERE id=? AND company=? AND revoked IS NULL',
      db.now,
      row.link_id,
      row.company,
    )
  db.run('UPDATE orders SET link_id=NULL,preview=NULL WHERE id=? AND company=?', row.id, row.company)
}
function approvedInputs(db: DB, row: Row, c: Company) {
  const allowed = new Set(decode<string[]>(row.files))
  if (row.type === 'design') {
    const draft = decode<Draft>(c.draft)
    for (const id of activeAssets({
      ...draft,
      blocks: draft.blocks.map((b) => ({ ...b, hidden: false })),
    }))
      allowed.add(id)
  }
  for (const a of db.all('SELECT id FROM assets WHERE company=? AND production=?', row.company, row.id))
    allowed.add(a.id)
  return allowed
}
function version(db: DB, row: Row, id = Number(row.delivery)) {
  const v = db.one<Delivery>(
    'SELECT id,status,base,payload FROM deliveries WHERE company=? AND order_id=? AND id=?',
    row.company,
    row.id,
    id,
  )
  ensure(v && Number(row.delivery) === v.id, 'Проверьте последнюю версию результата.', 409)
  return { ...v, data: resultSchema.parse(decode(v.payload)) }
}
function makeResult(db: DB, c: Company, row: Row, data: Result) {
  ensure(row.type === data.type, 'Неверный тип услуги')
  const original = decode<Draft>(c.draft)
  let draft = original,
    theme = c.theme,
    product: Product | undefined
  if (data.type === 'design') {
    theme = data.theme
    draft = draftSchema.parse({ ...original, ...data.style })
    const allowed = approvedInputs(db, row, c)
    const assets = activeAssets({ ...draft, blocks: draft.blocks.map((b) => ({ ...b, hidden: false })) })
    ensure(
      [...assets].every((id) => allowed.has(id)),
      'Файл не передан в заказ',
      403,
    )
    ensure(
      new Set(draft.blocks.map((b) => b.id)).size === draft.blocks.length &&
        new Set(draft.pages.map((p) => p.id)).size === draft.pages.length,
      'Повтор идентификатора страницы или блока.',
    )
  } else {
    product = starter(data.template)
    product.id = row.id
    product.sku = 'MODEL-' + row.id.slice(0, 8).toUpperCase()
    product.name = data.name
    product.priceMode = 'request'
    product.status = 'available'
    if (data.template === 'glb') {
      ensure(
        data.asset &&
          db.one(
            `SELECT 1 FROM assets WHERE company=? AND production=? AND id=? AND kind='glb'
        AND state='ready' AND archived IS NULL AND confirmed IS NOT NULL`,
            row.company,
            row.id,
            data.asset,
          ),
        'Загрузите модель в этот заказ и подтвердите размеры.',
        422,
      )
      product.asset = data.asset
    } else ensure(!data.asset, 'Шаблону не нужен файл GLB')
    // A standalone scene keeps the manufacturer's current catalog and client data out of model approvals.
    draft = {
      ...startingSite(original.name, ''),
      products: [product],
      phone: original.phone,
      email: original.email,
      privacy: original.privacy,
      consent: original.consent,
      timezone: original.timezone,
      zones: original.zones,
    }
    draft.blocks = draft.blocks.filter((b) => b.kind === 'hero')
    draft.blocks[0].title = data.name
    draft.blocks[0].subtitle = 'Проверка модели · ' + product.sku
  }
  const { snapshot, errors } = validateSite(
    db,
    { ...c, theme },
    { ...draft, publishPage: true, widgets: [] },
    row.id,
  )
  const failures = errors.filter(
    (e) =>
      ['media', 'catalog', 'site'].includes(e.tab) &&
      !(product && e.message === 'Хотя бы одному товару нужна рассчитанная цена'),
  )
  ensure(!failures.length, failures[0]?.message || 'Проверка результата не пройдена', 422, failures)
  return { draft, product, snapshot, theme }
}
function share(db: DB, row: Row, c: Company, v: ReturnType<typeof version>) {
  ensure(
    v.data.type === 'model' || c.revision === v.base,
    'Черновик компании обновился. Подготовьте версию с учётом изменений.',
    409,
  )
  const result = makeResult(db, c, row, v.data)
  revoke(db, row)
  const item = link(db, c, 'preview', json(result.snapshot), 7)
  db.run(
    'UPDATE orders SET link_id=?,preview=? WHERE id=? AND company=?',
    item.id,
    db.seal(item.url, 'preview:' + row.id),
    row.id,
    row.company,
  )
  db.run("UPDATE deliveries SET status='review',link=? WHERE id=?", item.id, v.id)
  return item
}
function enact(db: DB, row: Row, d: z.infer<typeof op>) {
  const c = next(db, row, d.seq)
  const { action, reason } = d
  if (action === 'offer') {
    ensure(['new', 'offered'].includes(row.status), 'Условия уже приняты или заказ закрыт.', 409)
    ensure(
      d.price && d.due && d.due > db.now && d.due < db.now + 730 * day,
      'Укажите цену и будущий срок до двух лет.',
    )
    row.price = d.price
    row.due = d.due
    db.run(
      'UPDATE orders SET price=?,due=? WHERE id=? AND company=?',
      d.price,
      d.due,
      row.id,
      row.company,
    )
    record(db, row, actor, 'offered', reason)
  }
  if (action === 'reject') {
    ensure(['new', 'offered'].includes(row.status), 'Сначала урегулируйте оплату.', 409)
    record(db, row, actor, 'rejected', reason)
  }
  if (action === 'start') {
    ensure(['paid', 'changes'].includes(row.status), 'Ожидается платёж или запрос изменений.', 409)
    record(db, row, actor, 'working', reason)
  }
  if (action === 'deliver') {
    ensure(ongoing(row.status) && d.version, 'Нужна версия для согласования.', 409)
    const v = version(db, row, d.version)
    ensure(v.status === 'draft', 'Создайте новую версию после правок.', 409)
    share(db, row, c, v)
    record(db, row, actor, 'review', reason, v.id)
  }
  return { ok: true }
}

function decide(db: DB, row: Row, who: string, d: z.infer<typeof customer>) {
  const c = next(db, row, d.seq)
  if (d.action === 'cancel') {
    ensure(
      ['new', 'offered', 'agreed'].includes(row.status) &&
        !db.one("SELECT 1 FROM payments WHERE order_id=? AND state<>'canceled'", row.id),
      'Есть счёт или работа уже началась. Проверьте раздел «Подписка».',
      409,
    )
    record(db, row, who, 'cancelled', d.feedback || 'Отмена заказа фабрикой')
  } else if (d.action === 'agree') {
    ensure(
      row.status === 'offered' && row.price && row.due && row.due > db.now,
      'Запросите актуальные условия.',
      409,
    )
    db.consent(c.id, who, 'service', row.seq, true, { id: row.id, price: row.price, due: row.due })
    record(db, row, who, 'agreed', 'Стоимость, условия и срок приняты. Оплата отдельно.')
  } else {
    ensure(row.status === 'review' && d.version, 'Заказ не на согласовании.', 409)
    const v = version(db, row, d.version)
    if (d.action === 'link') {
      share(db, row, c, v)
      db.audit(c.id, who, 'production.link', row.id, 'Обновлена ссылка на согласование', {
        version: v.id,
      })
      return { ok: true }
    }
    if (d.action === 'revise') {
      ensure(d.feedback.length >= 3, 'Укажите, какие нужны изменения.')
      revoke(db, row)
      db.run("UPDATE deliveries SET status='changes',feedback=? WHERE id=?", d.feedback, v.id)
      record(db, row, who, 'changes', d.feedback, v.id)
    } else {
      ensure(
        row.link_id &&
          db.one(
            'SELECT 1 FROM links WHERE id=? AND company=? AND expires>? AND revoked IS NULL',
            row.link_id,
            c.id,
            db.now,
          ),
        'Обновите ссылку и ещё раз проверьте результат.',
        409,
      )
      ensure(
        v.data.type === 'model' || c.revision === v.base,
        'Черновик изменился. Верните макет на доработку, чтобы сохранить правки.',
        409,
      )
      ensure(access(db, c).edit, 'Для обновления черновика восстановите доступ.', 423)
      const { draft, product, theme } = makeResult(db, c, row, v.data)
      const current = decode<Draft>(c.draft)
      const updated = product
        ? draftSchema.parse({
            ...current,
            products: [...current.products, { ...product, status: 'draft' }],
          })
        : draft
      const ids = activeAssets({
        ...updated,
        blocks: updated.blocks.map((b) => ({ ...b, hidden: false })),
      })
      if (product?.asset) ids.add(product.asset)
      for (const id of ids)
        db.run(
          'UPDATE assets SET production=NULL WHERE id=? AND company=? AND production=?',
          id,
          c.id,
          row.id,
        )
      if (!product) db.run('UPDATE companies SET theme=? WHERE id=?', theme, c.id)
      const { revision } = saveDraft(db, { ...c, theme }, who, updated, c.revision)
      db.run(
        'UPDATE orders SET approved=?,base=?,product=? WHERE id=?',
        db.now,
        revision,
        product?.id || null,
        row.id,
      )
      db.run("UPDATE deliveries SET status='approved' WHERE id=?", v.id)
      db.consent(c.id, who, 'service.approve', v.id, true, { id: row.id, revision })
      revoke(db, row)
      record(
        db,
        row,
        who,
        'approved',
        'Результат сохранён в черновике. Публикация выполняется отдельно.',
        v.id,
      )
    }
  }
  return { ok: true }
}

function dataForDesigner(db: DB, row: Row, c: Company) {
  const draft = decode<Draft>(c.draft)
  const base = startingSite(draft.name, '')
  if (row.type === 'design') {
    Object.assign(base, designFields.parse(draft))
    base.products = draft.products
      .filter((p) => p.status === 'available')
      .map((p) => ({
        ...p,
        price: null,
        cost: null,
        markup: 1,
        extras: {},
        variants: p.variants.filter((v) => v.enabled).map((v) => ({ ...v, extra: 0 })),
      }))
  }
  return {
    draft: base,
    revision: c.revision,
    theme: c.theme,
    order: describe(db, row, true),
    result: row.delivery ? version(db, row).data : undefined,
    versions: db.all<{
      id: number
      created: number
      status: string
      feedback: string
      link: string
      base: number
    }>(
      'SELECT id,created,status,feedback,link,base FROM deliveries WHERE company=? AND order_id=? ORDER BY id DESC',
      c.id,
      row.id,
    ),
  }
}
function fixedFiles(db: DB, row: Row, c: Company) {
  const ids = approvedInputs(db, row, c)
  return db
    .all(
      'SELECT id,name,kind,state,bytes,created,meta,confirmed,previous,archived,progress,error,production FROM assets WHERE company=? AND (production IS NULL OR production=?) ORDER BY created DESC',
      c.id,
      row.id,
    )
    .filter((r) => ids.has(r.id))
    .map((r) => ({ ...r, meta: JSON.parse(r.meta) }))
}
export function serviceRoutes(app: FastifyInstance, db: DB) {
  const team = '/api/team/:company/services',
    admin = '/api/control/production',
    base = admin + '/:order'
  app.get(team, async (req) => {
    const { c } = member(db, req, ['editor', 'owner'])
    return db
      .all<Row>(
        "SELECT * FROM orders WHERE company=? AND type IN ('model','design') ORDER BY updated DESC",
        c.id,
      )
      .map((r) => describe(db, r))
  })
  app.post(team, async (req) => {
    const { c, user } = member(db, req, ['editor', 'owner'])
    ensure(
      !c.blocked && user.email_ok && user.phone_key,
      'Подтвердите контакты и проверьте доступ.',
      403,
    )
    db.limit('order:' + c.id, 12, day)
    const d = request.parse(req.body)
    return db.tx(() => {
      ensure(new Set(d.files).size === d.files.length, 'Вложение добавлено повторно')
      for (const id of d.files)
        ensure(
          db.one(
            "SELECT 1 FROM assets WHERE company=? AND id=? AND production IS NULL AND archived IS NULL AND state='ready'",
            c.id,
            id,
          ),
          'Файл отсутствует в медиатеке.',
          404,
        )
      const id = uid()
      db.run(
        "INSERT INTO orders(id,company,type,brief,files,status,created,updated) VALUES(?,?,?,?,?,'new',?,?)",
        id,
        c.id,
        d.type,
        db.seal(d.brief, 'order:' + id),
        json(d.files),
        db.now,
        db.now,
      )
      const row = db.one<Row>('SELECT * FROM orders WHERE id=?', id)!
      db.consent(c.id, user.id, 'brief', 1, true, { id, type: d.type, files: d.files })
      record(db, row, user.id, 'new', 'Бриф передан в Forma')
      return { id }
    })
  })
  app.post(team + '/:order', async (req) => {
    const { c, user } = member(db, req, ['owner'])
    const d = customer.parse(req.body)
    return db.tx(() => decide(db, manual(db, req, c.id), user.id, d))
  })
  app.get(admin, async (req) => {
    operator(db, req)
    return {
      jobs: db.all(`SELECT o.id,o.company,o.type,o.created,o.updated,o.status,o.due,o.price FROM orders o JOIN companies c ON c.id=o.company WHERE o.type IN ('design','model')
      AND c.deleted IS NULL ORDER BY o.updated DESC`),
      library:
        db.all(`SELECT a.id,a.name,a.kind,a.company,a.state,a.created,a.confirmed,a.previous,a.error,a.archived,a.bytes,a.production
        FROM assets a JOIN companies c ON a.company=c.id WHERE c.deleted IS NULL AND a.kind='glb' ORDER BY a.created DESC`),
    }
  })
  app.get(base, async (req) => {
    operator(db, req)
    const row = manual(db, req),
      c = db.company(row.company)
    db.audit(row.company, actor, 'production.view', row.id, 'Проверка заказа и переданных материалов')
    return dataForDesigner(db, row, c)
  })
  app.post(base, async (req) => {
    operator(db, req, true)
    const d = op.parse(req.body)
    return db.tx(() => enact(db, manual(db, req), d))
  })
  app.post(base + '/version', async (req) => {
    operator(db, req)
    const d = z.object({ seq: z.int(), base: z.int(), data: resultSchema }).parse(req.body)
    return db.tx(() => {
      const row = manual(db, req),
        c = next(db, row, d.seq)
      ensure(ongoing(row.status), 'Заказ не в работе.', 409)
      ensure(
        d.data.type === 'model' || d.base === c.revision,
        'Черновик фабрики обновился, согласуйте новую версию.',
        409,
      )
      const result = makeResult(db, c, row, d.data)
      revoke(db, row)
      const id = Number(
        db.run(
          "INSERT INTO deliveries(company,order_id,created,base,payload,status) VALUES(?,?,?,?,?,'draft')",
          c.id,
          row.id,
          db.now,
          c.revision,
          json(d.data),
        ).lastInsertRowid,
      )
      db.run('UPDATE orders SET delivery=?,updated=?,seq=seq+1 WHERE id=?', String(id), db.now, row.id)
      const preview = link(db, c, 'preview', json(result.snapshot), 1)
      db.run('UPDATE deliveries SET link=? WHERE id=?', preview.id, id)
      db.audit(c.id, actor, 'production.version', row.id, 'Проверка версии результата', {
        version: id,
        base: c.revision,
      })
      return { id, url: preview.url, seq: row.seq + 1 }
    })
  })
  app.post(base + '/preview', async (req) => {
    operator(db, req)
    const d = z.object({ seq: z.int(), version: z.int() }).parse(req.body)
    return db.tx(() => {
      const row = manual(db, req),
        c = next(db, row, d.seq),
        v = version(db, row, d.version)
      ensure(ongoing(row.status) && v.status === 'draft', 'Версия уже отправлена или устарела.', 409)
      ensure(
        v.data.type === 'model' || c.revision === v.base,
        'Черновик фабрики обновился, согласуйте новую версию.',
        409,
      )
      const result = makeResult(db, c, row, v.data)
      revoke(db, row)
      const preview = link(db, c, 'preview', json(result.snapshot), 1)
      db.run('UPDATE deliveries SET link=? WHERE id=?', preview.id, v.id)
      db.audit(c.id, actor, 'production.preview', row.id, 'Обновлена закрытая ссылка дизайнера', {
        version: v.id,
      })
      return { id: v.id, url: preview.url }
    })
  })
  app.get(base + '/assets', async (req) => {
    operator(db, req)
    const row = manual(db, req)
    return fixedFiles(db, row, db.company(row.company))
  })
  app.get(base + '/media/:id/:part', async (req, res) => {
    operator(db, req)
    const row = manual(db, req),
      c = db.company(row.company)
    const { id } = fileParams.parse(req.params)
    ensure(!c.blocked && approvedInputs(db, row, c).has(id), 'Файл не передан в заказ', 403)
    return sendMedia(db, c, req, res)
  })
  function workspace(req: FastifyRequest) {
    operator(db, req)
    const row = manual(db, req)
    ensure(ongoing(row.status), 'Материалы принимаются только в работу по заказу.', 409)
    return { row, c: db.company(row.company) }
  }
  app.post(
    base + '/assets',
    {
      bodyLimit: maxUpload,
      onRequest: async (req) => {
        workspace(req)
      },
    },
    async (req) =>
      db.tx(() => {
        const { c, row } = workspace(req)
        db.limit('production-upload:' + row.id, 25, hour)
        return queueUpload(db, c, actor, req, row.id)
      }),
  )
  app.post(base + '/assets/:id', async (req) =>
    db.tx(() => {
      const { c, row } = workspace(req)
      const { id } = z.object({ id: idSchema }).parse(req.params)
      return assetAction(db, c, actor, id, assetInput.parse(req.body), row.id)
    }),
  )
}
export type ProductionDetails = ReturnType<typeof dataForDesigner>
