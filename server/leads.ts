import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { DB, ensure, Failure, decode, json, type Company } from './db'
import { access } from './access'
import { estimate, release, publicSite } from './pricing'
import { storefront } from './http'
import { day, hour, minute, token, uid } from './config'
import { mediaGrant } from './assets'
import { link, resolveLink } from './sites'
import {
  member,
  codeSchema,
  idSchema,
  phoneSchema,
  checkCode,
  consume,
  proofOf,
  sendCode,
  operator,
  mask,
} from './identity'
import { assignment } from '../src/platform/experiment'
import { notify } from './jobs'
import { forgetChallenge } from './erasure'
import type { Project } from '../src/core/model'
import type { Quote } from '../src/platform/schema'

const intakeClosed =
  'Сейчас принять проект не получится. Он не отправлен. Сохраните его на устройстве или скачайте файл.'
const id = z.string().regex(/^[A-Za-z0-9_-]{12,80}$/)
const tracking = z.object({
  session: id,
  projectId: id,
  source: z
    .enum([
      'direct',
      'advert',
      'manager',
      'site',
      'widget',
      'link',
      'iframe',
      'button',
      'salon',
      'qr',
      'search',
      'social',
    ])
    .default('direct'),
  campaign: z
    .string()
    .regex(/^[\w-]{0,48}$/)
    .refine((v) => !/[0-9]{7}/.test(v))
    .default(''),
  device: z.enum(['mobile', 'tablet', 'desktop']).default('desktop'),
  variant: z.enum(['form', 'configurator']).default('configurator'),
  experiment: z.int().nonnegative().optional(),
  actual: z.enum(['form', 'configurator']).optional(),
  fallback: z.enum(['', 'no-webgl', 'direct-form', 'switch-form', 'switch-3d']).optional(),
})
type Tracking = z.infer<typeof tracking>
const common = z.object({
  project: z.unknown(),
  signature: z.string().min(1).max(128),
  phone: phoneSchema,
  city: z.string().min(1).max(64),
  consent: z.literal(true),
  consentVersion: z.int(),
})
const sale = common.extend({
  proof: z.string().length(43),
  request: id,
  send: z.literal(true),
  advertising: z.boolean().default(false),
  name: z.string().trim().max(80).default(''),
  comment: z.string().trim().max(1000).default(''),
})
type Submission = z.infer<typeof sale>
type Context = { track: Tracking }
type Customer = { phone: string; name: string; comment: string }
type Lead = {
  id: string
  company: string
  contact_key: string
  contact: string | null
  city: string
  source: string
  campaign: string
  stage: string
  manager: string | null
  next_at: number | null
  refusal: string | null
  created: number
  updated: number
  deleted: number | null
  trial: number
  zone_version: number
  policy: number
  verified: number
  detail: string
}
type RecordProject = {
  id: string
  lead: string
  company: string
  release: number
  author: string
  created: number
  project: string
  quote: string
}
export function event(
  db: DB,
  company: string,
  track: Tracking,
  kind: string,
  product = '',
  reason = '',
  unique = '',
) {
  const c = db.company(company)
  const setting =
    track.experiment && track.experiment === c.published ? release(db, c).site.experiment : 'off'
  const version = setting === 'off' ? 0 : track.experiment!
  const session = db.hash('analytics:' + company, track.session)
  const project = db.hash('project:' + company, track.projectId)
  const key = db.hash(
    'event:' + company,
    [
      kind,
      version,
      kind === 'editor' ? track.actual : '',
      unique || session,
      unique ? '' : project,
      product,
      reason,
    ].join(':'),
  )
  db.run(
    'INSERT OR IGNORE INTO events(company,kind,created,session,project,source,device,product,variant,reason,uniq,experiment,actual,fallback) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    company,
    kind,
    db.now,
    session,
    project,
    track.source,
    track.device,
    product,
    version ? assignment(setting, track.session) : track.variant,
    reason,
    key,
    version,
    track.actual ?? '',
    track.fallback ?? '',
  )
}
function ensureOpen(db: DB, c: Company) {
  const a = access(db, c)
  ensure(a.accepting, intakeClosed, 423)
  return a
}
function eligible(db: DB, c: Company, phone: string) {
  const phoneKey = db.hash('phone', phone)
  const key = db.hash('contact:' + c.id, phoneKey)
  ensure(
    !db.one(
      'SELECT 1 FROM members m JOIN users u ON u.id=m.user_id WHERE m.company=? AND u.phone_key=?',
      c.id,
      phoneKey,
    ),
    'Сотрудникам доступна тестовая отправка в предпросмотре.',
    403,
  )
  ensure(
    !db.one('SELECT 1 FROM quota WHERE company=? AND contact_key=? AND delta=-1', c.id, key),
    'Это обращение ранее рассмотрено. Свяжитесь с компанией напрямую.',
    422,
  )
  if (!c.paid_once)
    ensure(
      !db.one(
        `SELECT 1 FROM quota q JOIN leads l ON l.company=q.company AND l.id=q.lead
    WHERE q.company=? AND q.contact_key=? AND l.deleted IS NOT NULL`,
        c.id,
        key,
      ),
      'Приём по этому номеру недоступен. Свяжитесь с компанией напрямую.',
      410,
    )
  return key
}
function validate(db: DB, c: Company, data: z.infer<typeof common>) {
  const a = ensureOpen(db, c)
  const s = release(db, c)
  const zone = s.site.zones.find((z) => z.id === data.city && !z.exclude)
  ensure(
    zone &&
      !s.site.zones.some(
        (z) => z.exclude && (z.id === data.city || (z.city === zone.city && z.region === zone.region)),
      ),
    'Выберите обслуживаемый населённый пункт и регион',
    422,
  )
  const key = eligible(db, c, data.phone)
  const { project, quote, signature } = estimate(db, c, data.project, s)
  ensure(
    data.signature === signature && data.consentVersion === c.published,
    'Стоимость или условия изменились. Проверьте обновлённую смету и согласие.',
    409,
    { signature, quote, consent: s.site.consent, privacy: s.site.privacy, zones: s.site.zones },
  )
  return { a, zone, key, project, quote, chat: s.site.chat }
}
function saveProject(db: DB, c: Company, lead: string, project: Project, quote: Quote, actor: string) {
  const id = uid()
  db.run(
    'INSERT INTO projects VALUES(?,?,?,?,?,?,?,?)',
    id,
    c.id,
    lead,
    db.now,
    quote.release,
    json(project),
    json(quote),
    actor,
  )
  return id
}
export function activity(
  db: DB,
  company: string,
  lead: string,
  actor: string,
  type: string,
  data: unknown,
) {
  db.run(
    'INSERT INTO activity(company,lead,actor,type,data,created) VALUES(?,?,?,?,?,?)',
    company,
    lead,
    actor,
    type,
    db.seal(data, 'lead:' + lead),
    db.now,
  )
}
function submit(db: DB, company: string, data: Submission) {
  const digest = db.hash('submission:' + company, json(data))
  return db.tx(() => {
    const saved = db.one(
      'SELECT digest,result FROM submissions WHERE company=? AND request=?',
      company,
      data.request,
    )
    if (saved) {
      ensure(saved.digest === digest, 'Этот ключ уже относится к другой отправке', 409)
      return JSON.parse(saved.result)
    }
    const c = db.company(company)
    const { a, zone, key, project, quote, chat } = validate(db, c, data)
    const proof = proofOf(db, data.proof, company, 'lead')
    ensure(
      db.hash('contact:' + company, proof.address_key) === key && proof.subject === 'buyer',
      'Подтвердите новый номер телефона',
      403,
    )
    const { track } = db.open<Context>(proof.context, 'context:' + proof.id)
    const existing = a.chargeQuota
      ? db.value<string>(
          'SELECT lead FROM quota WHERE company=? AND contact_key=? AND delta=1',
          company,
          key,
        )
      : undefined
    const lead = existing || uid()
    const city = zone.city + ' · ' + zone.region
    const contact = db.seal(
      { phone: data.phone, name: data.name, comment: data.comment },
      'lead:' + lead,
    )
    if (!existing) {
      db.run(
        `INSERT INTO leads(id,company,contact_key,contact,city,source,campaign,created,updated,trial,zone_version,policy,verified,detail)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        lead,
        company,
        key,
        contact,
        city,
        track.source,
        track.campaign,
        db.now,
        db.now,
        +a.chargeQuota,
        c.published,
        c.policy,
        proof.verified,
        json({
          zone: zone.id,
          device: track.device,
          variant: track.variant,
          actual: track.actual,
          fallback: track.fallback,
          experiment: track.experiment,
        }),
      )
    } else {
      ensure(
        db.run(
          'UPDATE leads SET updated=? WHERE company=? AND id=? AND deleted IS NULL',
          db.now,
          company,
          existing,
        ).changes,
        'Предыдущий контакт отозван. Свяжитесь с компанией напрямую.',
        410,
      )
    }
    const projectId = saveProject(db, c, lead, project, quote, 'customer')
    activity(db, company, lead, 'system', existing ? 'repeat' : 'received', {
      projectId,
      city,
      version: c.published,
      zone: zone.id,
      source: track.source,
      ...(existing ? { name: data.name, comment: data.comment } : {}),
    })
    db.consent(company, lead, 'calculation', c.published!, true, { projectId })
    db.consent(company, lead, 'marketing', c.published!, data.advertising, { projectId })
    if (a.chargeQuota && !existing) {
      db.run(
        'INSERT INTO quota(company,lead,contact_key,delta,reason,created) VALUES(?,?,?,1,?,?)',
        company,
        lead,
        key,
        'Первый проект с подтверждённого номера',
        db.now,
      )
      event(db, company, track, 'counted', '', '', lead)
      if (a.remaining === 2)
        notify(
          db,
          company,
          'Осталось одно бесплатное обращение',
          'Можно подключить подписку заранее. Третья заявка входит в тест.',
          'billing',
          true,
        )
      if (a.remaining === 1)
        notify(
          db,
          company,
          'Тест завершён',
          'Все проекты доступны. Чтобы продолжить приём, подключите подписку.',
          'billing',
          true,
        )
    }
    event(db, company, track, existing ? 'duplicate' : 'accepted', '', '', projectId)
    consume(db, proof.id)
    // The short reference only filters a signed-in employee's own inbox. No public project grant.
    const reference = lead.slice(0, 8)
    const inbox = db.cfg.url.origin + '/app?company=' + c.id + '&tab=leads#ref-' + reference
    const chatUrl = chat
      ? chat +
        '?text=' +
        encodeURIComponent('Здравствуйте! Обращаюсь по заявке № ' + reference + '\n' + inbox)
      : undefined
    const result = { number: lead, project: projectId, quote, accepted: true, chatUrl }
    db.run(
      'INSERT INTO submissions VALUES(?,?,?,?,?)',
      company,
      data.request,
      digest,
      json(result),
      db.now,
    )
    notify(
      db,
      company,
      existing ? 'Новая версия проекта' : 'Новый проект',
      'Откройте заявку № ' + reference + ' в кабинете.',
      'leads#ref-' + reference,
      false,
      true,
      { lead, project: projectId },
    )
    return result
  })
}
export function intakeRoutes(app: FastifyInstance, db: DB) {
  const base = '/api/store/:slug'
  app.get(base + '/availability', async (req) => {
    const c = storefront(db, req)
    return { accepting: access(db, c).accepting }
  })
  app.post(base + '/event', async (req) => {
    const c = storefront(db, req)
    const { track, kind, product } = z
      .object({
        track: tracking,
        kind: z.enum(['visit', 'interact', 'editor', 'add', 'quote', 'save', 'form']),
        product: z.string().max(64).default(''),
      })
      .parse(req.body)
    if (product)
      ensure(
        release(db, c).site.products.some((p) => p.id === product),
        'Товар не найден',
        404,
      )
    event(db, c.id, track, kind, product)
    return { ok: true }
  })
  app.post(base + '/request-code', async (req) => {
    const c = storefront(db, req)
    const data = common.extend({ track: tracking }).parse(req.body)
    try {
      validate(db, c, data)
      return sendCode(db, {
        purpose: 'lead',
        subject: 'buyer',
        tenant: c.id,
        address: data.phone,
        ip: req.ip,
        context: { track: data.track },
      })
    } catch (e) {
      if (e instanceof Failure && e.status !== 403)
        event(
          db,
          c.id,
          data.track,
          'refused',
          '',
          ({ 423: 'closed', 422: 'region', 409: 'changed', 429: 'limit' } as Record<number, string>)[
            e.status
          ] || 'provider',
        )
      throw e
    }
  })
  app.post(base + '/code-status', async (req) => {
    const c = storefront(db, req)
    const { id } = z.object({ id: idSchema }).parse(req.body)
    const state = db.value<string>(
      `SELECT j.state FROM jobs j JOIN challenges c ON c.id=j.challenge AND c.tenant=j.company
      WHERE c.id=? AND c.tenant=? AND c.purpose='lead' AND c.used IS NULL AND c.verified IS NULL AND c.expires>?`,
      id,
      c.id,
      db.now,
    )
    return {
      state:
        state === 'done'
          ? 'sent'
          : state === 'queued' || state === 'running'
            ? 'pending'
            : 'unavailable',
    }
  })
  app.post(base + '/verify', async (req) => {
    const c = storefront(db, req)
    const { id, code, phone } = z
      .object({ id: idSchema, code: codeSchema, phone: phoneSchema })
      .parse(req.body)
    ensureOpen(db, c)
    eligible(db, c, phone)
    const { proof, c: ch } = checkCode(db, id, code, 'lead', c.id, 'buyer', phone)
    event(db, c.id, db.open<Context>(ch.context, 'context:' + id).track, 'verified')
    return { proof }
  })
  app.post(base + '/submit', async (req) => {
    const c = storefront(db, req)
    const data = sale.parse(req.body)
    try {
      return submit(db, c.id, data)
    } catch (e) {
      // A losing last-slot request must not be a second, hidden lead.
      if (e instanceof Failure && e.status === 423) {
        db.tx(() => {
          const id = db.value<string>(
            "SELECT id FROM challenges WHERE tenant=? AND purpose='lead' AND proof=? AND used IS NULL",
            c.id,
            db.hash('proof', data.proof),
          )
          if (id) forgetChallenge(db, id)
        })
      }
      throw e
    }
  })
}
export function projectData(db: DB, c: Company, id: string) {
  const p = db.one<RecordProject>('SELECT * FROM projects WHERE id=? AND company=?', id, c.id)
  ensure(p, 'Срок хранения проекта истёк или доступ отозван', 410)
  const snapshot = release(db, c, p.release)
  return {
    project: decode<Project>(p.project),
    quote: decode<Quote>(p.quote),
    site: publicSite(db, c, snapshot, true, p.release),
    id: p.id,
    lead: p.lead,
  }
}
export function leadRoutes(app: FastifyInstance, db: DB) {
  const base = '/api/team/:company'
  app.get(base + '/leads', async (req) => {
    const { c } = member(db, req, ['owner', 'manager'])
    const q = z
      .object({
        from: z.coerce.number().optional(),
        to: z.coerce.number().optional(),
        source: z.string().optional(),
        manager: z.string().optional(),
        stage: z.string().optional(),
      })
      .parse(req.query)
    ensure(q.from === undefined || q.to === undefined || q.from <= q.to, 'Начальная дата позже конечной')
    let query =
      'SELECT l.*,(SELECT count(*) FROM projects p WHERE p.company=l.company AND p.lead=l.id) AS versions FROM leads l WHERE company=? AND deleted IS NULL AND created BETWEEN ? AND ?'
    const args: (string | number)[] = [c.id, q.from ?? 0, q.to ?? db.now]
    for (const field of ['manager', 'source', 'stage'] as const)
      if (q[field]) {
        query += ' AND ' + field + '=?'
        args.push(q[field])
      }
    return db.all<Lead & { versions: number }>(query + ' ORDER BY created DESC', ...args).map((l) => {
      const customer = db.open<Customer>(l.contact!, 'lead:' + l.id)
      return {
        id: l.id,
        city: l.city,
        source: l.source,
        created: l.created,
        stage: l.stage,
        manager: l.manager,
        next_at: l.next_at,
        late: l.next_at !== null && l.next_at < db.now && l.stage !== 'paid' && l.stage !== 'declined',
        versions: l.versions,
        customer,
      }
    })
  })
  function detail(req: FastifyRequest, owner = false) {
    const { c, user, role } = member(db, req, owner ? ['owner'] : ['owner', 'manager'])
    const { lead } = z.object({ lead: idSchema }).parse(req.params)
    const l = db.one<Lead>(
      'SELECT * FROM leads WHERE company=? AND id=? AND deleted IS NULL',
      c.id,
      lead,
    )
    ensure(l, 'Заявка не найдена', 404)
    return { c, user, l, role }
  }
  app.get(base + '/leads/:lead', async (req) => {
    const { c, l } = detail(req)
    const { contact, contact_key, refusal, ...row } = l
    const dispute = db.one('SELECT * FROM disputes WHERE company=? AND lead=?', c.id, l.id)
    const quota = db.all('SELECT delta,created,reason FROM quota WHERE company=? AND lead=?', c.id, l.id)
    const activity = db
      .all('SELECT * FROM activity WHERE company=? AND lead=? ORDER BY id DESC', c.id, l.id)
      .map((a) => ({ ...a, data: db.open(a.data, 'lead:' + l.id) }))
    const projects = db
      .all<RecordProject>(
        'SELECT * FROM projects WHERE company=? AND lead=? ORDER BY created DESC,rowid DESC',
        c.id,
        l.id,
      )
      .map((p) => ({ ...p, project: JSON.parse(p.project), quote: JSON.parse(p.quote) }))
    const related = db.all(
      'SELECT id,created,stage FROM leads WHERE company=? AND contact_key=? AND deleted IS NULL AND id<>? ORDER BY created DESC',
      c.id,
      contact_key,
      l.id,
    )
    const marketing = !!db.value(
      "SELECT decision FROM consents WHERE company=? AND subject=? AND purpose='marketing' ORDER BY id DESC LIMIT 1",
      c.id,
      l.id,
    )
    return {
      ...row,
      related,
      marketing,
      refusal: refusal ? db.open(refusal, 'lead:' + l.id) : '',
      customer: db.open<Customer>(contact!, 'lead:' + l.id),
      detail: JSON.parse(l.detail),
      dispute: dispute
        ? { ...dispute, comment: db.open(dispute.comment, 'dispute:' + dispute.id) }
        : null,
      quota,
      activity,
      projects,
      until: l.created + db.terms(l.policy).disputeHours * hour,
    }
  })
  app.post(base + '/leads/:lead', async (req) => {
    const { c, user, l } = detail(req)
    const d = z
      .object({
        reached: z.boolean().optional(),
        qualified: z.boolean().optional(),
        preparation: z.int().min(0).max(100000).nullable().optional(),
        received: z.int().positive().max(100000000).nullable().optional(),
        margin: z.int().min(-100000000).max(100000000).nullable().optional(),
        sale: z.int().positive().max(100000000).nullable().optional(),
        stage: z.enum(['new', 'contact', 'estimate', 'measure', 'contract', 'paid', 'declined']),
        refusal: z.string().trim().max(500).default(''),
        manager: idSchema.nullable(),
        next: z.int().nullable(),
        note: z.string().trim().max(2500).default(''),
        updated: z.int(),
      })
      .parse(req.body)
    ensure(d.stage !== 'declined' || d.refusal, 'Укажите причину отказа')
    ensure(
      !d.manager ||
        db.one(
          "SELECT 1 FROM members WHERE company=? AND user_id=? AND role IN ('owner','manager')",
          c.id,
          d.manager,
        ),
      'Сотрудник недоступен',
    )
    const stamp = Math.max(db.now, l.updated + 1)
    const details = JSON.parse(l.detail)
    const milestones = (details.milestones ??= {})
    milestones[d.stage] ??= db.now
    if (d.reached) milestones.reached ??= db.now
    if (d.qualified) milestones.qualified ??= db.now
    if (d.received) milestones.received ??= db.now
    for (const key of ['received', 'margin', 'preparation'] as const)
      if (d[key] !== undefined) details[key] = d[key]
    db.tx(() => {
      ensure(
        db.run(
          'UPDATE leads SET detail=?,stage=?,manager=?,next_at=?,refusal=?,updated=? WHERE company=? AND id=? AND updated=?',
          json({
            ...details,
            sale:
              d.stage === 'paid' ? (d.sale === undefined ? JSON.parse(l.detail).sale : d.sale) : null,
          }),
          d.stage,
          d.manager,
          d.next,
          d.stage === 'declined' ? db.seal(d.refusal, 'lead:' + l.id) : null,
          stamp,
          c.id,
          l.id,
          d.updated,
        ).changes,
        'Карточка уже изменена. Обновите данные.',
        409,
      )
      activity(db, c.id, l.id, user.id, 'edit', { ...d, previous: l.stage })
    })
    return { ok: true }
  })
  app.get(base + '/project/:id', async (req) => {
    const { c } = member(db, req, ['manager', 'owner'])
    const { id } = z.object({ id: idSchema }).parse(req.params)
    return projectData(db, c, id)
  })
  app.post(base + '/project/:id/quote', async (req) => {
    const { c } = member(db, req, ['manager', 'owner'])
    const { id } = z.object({ id: idSchema }).parse(req.params)
    const { project } = z.object({ project: z.unknown() }).parse(req.body)
    const { quote } = projectData(db, c, id)
    return { quote: estimate(db, c, project, release(db, c, quote.release), quote.release).quote }
  })
  app.post(base + '/leads/:lead/version', async (req) => {
    const { c, l, user } = detail(req)
    const { project, source } = z.object({ project: z.unknown(), source: idSchema }).parse(req.body)
    const version = db.value(
      'SELECT release FROM projects WHERE id=? AND lead=? AND company=?',
      source,
      l.id,
      c.id,
    )
    ensure(version, 'Проект не найден', 404)
    const copy = estimate(db, c, project, release(db, c, version), version)
    return db.tx(() => {
      const id = saveProject(db, c, l.id, copy.project, copy.quote, user.id)
      activity(db, c.id, l.id, user.id, 'version', { source, id })
      return { id }
    })
  })
  app.post(base + '/leads/:lead/share', async (req) => {
    const { c, l, user } = detail(req)
    const { id, days, offer } = z
      .object({ id: idSchema, days: z.int().min(1).max(30), offer: z.boolean().default(false) })
      .parse(req.body)
    ensure(
      db.one('SELECT 1 FROM projects WHERE company=? AND lead=? AND id=?', c.id, l.id, id),
      'Проект не найден',
      404,
    )
    ensure(!c.blocked, 'Доступ ограничен', 403)
    const result = link(db, c, offer ? 'offer' : 'project', id, days)
    activity(db, c.id, l.id, user.id, 'shared', { id, expires: result.expires, link: result.id })
    return result
  })
  app.post('/api/offer', async (req) => {
    const { key, decision } = z
      .object({ key: z.string().length(43), decision: z.enum(['measure', 'agree']).optional() })
      .parse(req.body)
    const { c, row } = resolveLink(db, key, 'offer')
    req.accounted = c.id
    const { project, quote, site, lead } = projectData(db, c, row.target)
    if (decision) {
      db.limit('offer:' + row.id, 8, hour)
      const action = 'offer.' + decision
      db.tx(() => {
        const seen = db.all(
          'SELECT data FROM activity WHERE company=? AND lead=? AND type=?',
          c.id,
          lead,
          action,
        )
        if (seen.some((a) => db.open<{ link: string }>(a.data, 'lead:' + lead).link === row.id)) return
        activity(db, c.id, lead, 'customer', action, { link: row.id, version: row.target.slice(0, 8) })
        db.notice(
          c.id,
          'Ответ на предложение',
          decision === 'agree' ? 'Выбран вариант' : 'Запрошен замер',
          'leads#lead-' + lead,
        )
      })
      return { ok: true }
    }
    return {
      project,
      quote,
      version: row.target.slice(0, 8),
      created: row.created,
      expires: row.expires,
      brand: site.name,
      phone: site.phone,
      email: site.email,
      accent: site.accent,
      timezone: site.timezone,
      grant: mediaGrant(db, row.id),
    }
  })
  app.post('/api/project', async (req) => {
    const { key } = z.object({ key: z.string().length(43) }).parse(req.body)
    const { c, row } = resolveLink(db, key, 'project')
    req.accounted = c.id
    const { project, quote, site } = projectData(db, c, row.target)
    return { project, quote, site: { ...site, grant: mediaGrant(db, row.id) } }
  })
  app.post(base + '/leads/:lead/dispute', async (req) => {
    const { c, user, l } = detail(req, true)
    const { category, comment } = z
      .object({
        category: z.enum(['duplicate', 'spam', 'zone', 'technical']),
        comment: z.string().trim().min(3).max(1200),
      })
      .parse(req.body)
    ensure(
      l.trial && db.now <= l.created + db.terms(l.policy).disputeHours * hour,
      'Срок подачи спора истёк или обращение не на тесте',
    )
    return db.tx(() => {
      const id = uid()
      ensure(
        db.run(
          'INSERT OR IGNORE INTO disputes(id,company,lead,category,comment,created) VALUES(?,?,?,?,?,?)',
          id,
          c.id,
          l.id,
          category,
          db.seal(comment, 'dispute:' + id),
          db.now,
        ).changes,
        'Спор уже подан',
        409,
      )
      activity(db, c.id, l.id, user.id, 'dispute', { category, id })
      db.notice(null, 'Новый спор', c.name + ' · ' + l.id.slice(0, 8), 'disputes')
      return { id }
    })
  })
  app.post('/api/control/dispute', async (req) => {
    operator(db, req, true)
    const { id, reason, approve } = z
      .object({ id: idSchema, reason: z.string().trim().min(3).max(500), approve: z.boolean() })
      .parse(req.body)
    return db.tx(() => {
      const d = db.one('SELECT * FROM disputes WHERE id=? AND resolved IS NULL', id)
      ensure(d, 'Спор уже закрыт или не найден', 409)
      const c = db.company(d.company),
        decision = approve ? 'approved' : 'rejected'
      db.run(
        'UPDATE disputes SET resolved=?,decision=?,reason=? WHERE id=?',
        db.now,
        decision,
        reason,
        id,
      )
      if (approve) {
        ensure(
          db.run(
            'INSERT INTO quota(company,lead,contact_key,delta,reason,created) SELECT company,lead,contact_key,-1,?,? FROM quota WHERE lead=? AND company=? AND delta=1',
            reason,
            db.now,
            d.lead,
            c.id,
          ).changes,
          'Зачёт не найден',
        )
        if (c.paid_once)
          db.notice(
            null,
            'Решение о компенсации',
            c.name + ' · спор одобрен после оплаты. Рассмотрите отдельную компенсацию.',
            'companies',
          )
      }
      if (db.one('SELECT 1 FROM leads WHERE id=? AND company=? AND deleted IS NULL', d.lead, c.id))
        activity(db, c.id, d.lead, 'operator', 'decision', { decision, reason })
      db.audit(c.id, 'operator', 'dispute.' + decision, id, reason, { lead: d.lead })
      notify(db, c.id, approve ? 'Спор одобрен' : 'Спор отклонён', reason, 'leads', true)
      return { ok: true }
    })
  })
}
