import { z } from 'zod'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { DB, ensure, decode, type User, type Company } from './db'
import { hour, minute, uid } from './config'
import {
  idSchema,
  session,
  sendCode,
  checkCode,
  consume,
  member,
  phoneSchema,
  passwordSchema,
  codeSchema,
  verifyPassword,
  logout,
} from './identity'
import { recordRequest, forgetCompany, forgetLead, forgetUser, markRemoved } from './erasure'
import { notify } from './jobs'
import { account } from './accounting'
import { statement } from './billing'
import type { Payment } from './accounting'
import type { Draft } from '../src/platform/schema'
import { slugSchema } from '../src/platform/schema'

const subject = z.object({
  lead: idSchema,
  phone: phoneSchema,
  kind: z.enum(['copy', 'correct', 'withdraw', 'delete']),
  confirm: z.literal(true),
})
const change = subject.extend({
  id: idSchema,
  code: codeSchema,
  name: z.string().trim().max(80).optional(),
  comment: z.string().trim().max(1000).optional(),
})
const password = z.object({ password: passwordSchema })
const authorize = password.extend({ confirm: z.literal(true), id: idSchema, code: codeSchema })
type Customer = { phone: string; name: string; comment: string }
type Card = {
  id: string
  contact: string
  created: number
  updated: number
  city: string
  zone_version: number
  source: string
  policy: number
}

function card(db: DB, company: string, d: z.infer<typeof subject>) {
  const key = db.hash('contact:' + company, db.hash('phone', d.phone))
  return db.one<Card>(
    `SELECT id,contact,created,updated,city,zone_version,source,policy FROM leads
    WHERE id=? AND company=? AND contact_key=? AND deleted IS NULL`,
    d.lead,
    company,
    key,
  )
}
function agreements(db: DB, company: string, subject: string) {
  return db.all<{ purpose: string; version: string; created: number; decision: number }>(
    'SELECT purpose,version,created,decision FROM consents WHERE company IS ? AND subject=? ORDER BY id',
    company || null,
    subject,
  )
}
function customerData(db: DB, company: string, l: Card) {
  const { contact, ...order } = l
  const customer = db.open<Customer>(contact, 'lead:' + l.id)
  const versions = db
    .all(
      'SELECT id,created,release,project,quote FROM projects WHERE company=? AND lead=? ORDER BY created,rowid',
      company,
      l.id,
    )
    .map((v) => ({
      id: v.id,
      created: v.created,
      release: v.release,
      project: JSON.parse(v.project),
      quote: JSON.parse(v.quote),
    }))
  const consents = agreements(db, company, l.id)
  const terms = db.all(
    `SELECT DISTINCT id,json_extract(snapshot,'$.site.consent') AS consent,json_extract(snapshot,'$.site.privacy') AS privacy FROM releases
    WHERE company=? AND id IN (SELECT release FROM projects WHERE lead=? AND company=?)`,
    company,
    l.id,
    company,
  )
  return { order, customer, versions, consents, terms, retentionDays: db.terms(l.policy).retentionDays }
}
export type SubjectData = ReturnType<typeof customerData>
function subjectRoutes(app: FastifyInstance, db: DB) {
  const root = '/api/store/:slug/privacy'
  // Also usable at the service address when the shop was unpublished or the subscription stopped.
  function companyId(req: FastifyRequest) {
    const { slug } = z.object({ slug: slugSchema }).parse(req.params)
    const id = db.value<string>('SELECT id FROM companies WHERE slug=? AND deleted IS NULL', slug)
    ensure(id && (!req.storefront || req.storefront === id), 'Компания не найдена', 404)
    req.accounted = id
    return id
  }
  app.post(root + '/code', async (req) => {
    const d = subject.parse(req.body),
      tenant = companyId(req)
    db.limit('privacy-ip:' + req.ip, 30, hour)
    // An unauthenticated caller cannot look up a customer's history by telephone.
    if (!card(db, tenant, d)) return { id: uid(), wait: 60 }
    const result = sendCode(db, {
      purpose: 'privacy',
      subject: d.lead,
      tenant,
      address: d.phone,
      ip: req.ip,
      context: { kind: d.kind },
    })
    return { id: result.id, wait: result.wait }
  })
  app.post(root + '/request', async (req) => {
    const d = change.parse(req.body),
      tenant = companyId(req)
    db.limit('privacy-verify:' + req.ip, 60, hour)
    if (d.kind === 'correct')
      ensure(
        d.name !== undefined && d.comment !== undefined,
        'Введите новые данные, пустое поле будет очищено.',
      )
    const { c } = checkCode(db, d.id, d.code, 'privacy', tenant, d.lead, d.phone)
    ensure(
      db.open<{ kind: string }>(c.context, 'context:' + d.id).kind === d.kind,
      'Запросите код для выбранного действия.',
      403,
    )
    return db.tx(() => {
      const l = card(db, tenant, d)
      ensure(l, 'Обращение недоступно', 410)
      consume(db, d.id)
      const id = recordRequest(db, tenant, l.id, d.kind, 'customer')
      if (d.kind === 'copy') return { id, data: customerData(db, tenant, l) }
      if (d.kind === 'correct') {
        db.run(
          'UPDATE leads SET updated=?,contact=? WHERE company=? AND id=?',
          Math.max(l.updated + 1, db.now),
          db.seal({ phone: d.phone, name: d.name, comment: d.comment }, 'lead:' + l.id),
          tenant,
          l.id,
        )
        markRemoved(db, 'correction', tenant, l.id)
      } else if (d.kind === 'withdraw') {
        const key = db.hash('contact:' + tenant, db.hash('phone', d.phone))
        for (const row of db.all(
          'SELECT id,zone_version FROM leads WHERE company=? AND contact_key=? AND deleted IS NULL',
          tenant,
          key,
        )) {
          db.consent(tenant, row.id, 'marketing', row.zone_version, false, { id })
          markRemoved(db, 'consent', tenant, row.id)
        }
      } else forgetLead(db, tenant, l.id, 'customer', 'Отзыв и удаление по запросу покупателя')
      const title = {
        correct: 'Покупатель уточнил данные',
        withdraw: 'Согласие на предложения отозвано',
        delete: 'Данные покупателя удалены',
      }[d.kind]
      notify(
        db,
        tenant,
        title,
        'Заявка № ' + l.id.slice(0, 8) + '. Учтите запрос в своих выгрузках и других системах.',
        'privacy',
        true,
      )
      return { id }
    })
  })
}

async function currentUser(db: DB, req: FastifyRequest): Promise<User> {
  const s = session(db, req),
    u = db.user(s.user_id)
  const d = password.parse(req.body)
  db.limit('sensitive:' + u.id, 12, 10 * minute)
  ensure(await verifyPassword(d.password, u.password), 'Проверьте пароль', 403)
  const again = session(db, req),
    fresh = db.user(again.user_id)
  ensure(
    s.id === again.id && fresh.password === u.password && fresh.email === u.email,
    'Повторите вход',
    401,
  )
  return fresh
}
function companyData(db: DB, c: Company) {
  const id = c.id
  // Dedicated authenticated export. No private notes from Forma, merchant tokens, card bindings, credentials or originals.
  const leads = db
    .all<Card>(
      'SELECT id,contact,created,updated,city,zone_version,source,policy,stage,manager,refusal,next_at,campaign FROM leads WHERE company=? AND deleted IS NULL ORDER BY created',
      id,
    )
    .map((l) => {
      const data = customerData(db, id, l)
      const row = data.order as typeof data.order & { refusal: string | null }
      if (row.refusal) row.refusal = db.open(row.refusal, 'lead:' + l.id)
      const history = db
        .all(
          'SELECT type,actor,data,created FROM activity WHERE company=? AND lead=? ORDER BY id',
          id,
          l.id,
        )
        .map((h) => ({ ...h, data: db.open(h.data, 'lead:' + l.id) }))
      return { ...data, history }
    })
  return {
    company: {
      id,
      name: c.name,
      slug: c.slug,
      created: c.created,
      theme: c.theme,
      revision: c.revision,
      publication: c.published,
      tariff: db.terms(c.policy),
      customer: account(db, c),
    },
    draft: decode<Draft>(c.draft),
    releases: db
      .all('SELECT id,created,snapshot FROM releases WHERE company=? ORDER BY id', id)
      .map((r) => ({ ...r, snapshot: JSON.parse(r.snapshot) })),
    catalogs: db
      .all('SELECT revision,created,snapshot FROM catalogs WHERE company=? ORDER BY id', id)
      .map((r) => ({ ...r, snapshot: JSON.parse(r.snapshot) })),
    team: db.all(
      'SELECT m.role,m.joined,u.email FROM members m JOIN users u ON u.id=m.user_id WHERE m.company=?',
      id,
    ),
    domains: db.all('SELECT host,verified,tls FROM domains WHERE company=?', id),
    files: db.all(
      'SELECT id,name,kind,bytes,state,confirmed,previous,archived,created FROM assets WHERE company=? AND production IS NULL',
      id,
    ),
    leads,
    quota: db.all('SELECT lead,delta,reason,created FROM quota WHERE company=?', id),
    services: db
      .all('SELECT id,type,brief,status,created,price,due,feedback FROM orders WHERE company=?', id)
      .map((o) => ({ ...o, brief: db.open(o.brief, 'order:' + o.id) })),
    payments: db
      .all<Payment>('SELECT * FROM payments WHERE company=?', id)
      .map((p) => ({ ...statement(db, p), url: null })),
    requests: db.all('SELECT id,kind,subject,created,resolved FROM privacy WHERE company=?', id),
    consents: db.all(
      'SELECT purpose,subject,version,decision,created FROM consents WHERE company=?',
      id,
    ),
  }
}
export function privacyRoutes(app: FastifyInstance, db: DB) {
  subjectRoutes(app, db)
  const team = '/api/team/:company/privacy',
    accountPath = '/api/team/personal'
  app.get(team, async (req) => {
    const { c } = member(db, req, ['owner'])
    return {
      requests: db.all(
        'SELECT id,kind,subject,created,resolved FROM privacy WHERE company=? ORDER BY created DESC LIMIT 200',
        c.id,
      ),
      consents: db.all(
        "SELECT purpose,version,created,decision,subject FROM consents WHERE company=? AND purpose IN ('marketing','calculation') ORDER BY id DESC LIMIT 200",
        c.id,
      ),
      pending: db.value(
        "SELECT count(*) FROM payments WHERE company=? AND state IN ('creating','pending','review')",
        c.id,
      ),
      services: db.value(
        "SELECT count(*) FROM orders WHERE company=? AND status IN ('paid','working','changes','review')",
        c.id,
      ),
      years: db.cfg.recordYears,
    }
  })
  app.post(team + '/export', async (req) => {
    member(db, req, ['owner'])
    const user = await currentUser(db, req)
    const { c } = member(db, req, ['owner'])
    db.limit('export:' + c.id, 10, hour)
    return db.tx(() => {
      const data = companyData(db, c)
      return { id: recordRequest(db, c.id, user.id, 'export', user.id), data }
    })
  })
  app.post(team + '/erase-lead', async (req) => {
    member(db, req, ['owner'])
    const d = password
      .extend({
        lead: idSchema,
        confirm: z.literal(true),
        basis: z.enum(['request', 'expired', 'incorrect']),
      })
      .parse(req.body)
    const user = await currentUser(db, req)
    const { c } = member(db, req, ['owner'])
    const reasons = {
      request: 'Запрос проверен компанией',
      expired: 'Цель обработки достигнута',
      incorrect: 'Ошибочно переданные данные',
    }
    return db.tx(() => {
      ensure(forgetLead(db, c.id, d.lead, user.id, reasons[d.basis]), 'Не найдена активная заявка', 404)
      return { id: recordRequest(db, c.id, d.lead, 'erase', user.id) }
    })
  })
  app.post(accountPath + '/export', async (req) => {
    const u = await currentUser(db, req)
    return {
      id: recordRequest(db, '', u.id, 'personal', u.id),
      data: {
        id: u.id,
        email: u.email,
        verified: !!u.email_ok,
        phone: u.phone ? db.open(u.phone, 'user:' + u.id) : null,
        created: u.created,
        updated: u.changed,
        agreements: agreements(db, '', u.id),
        companies: db.all(
          'SELECT c.id,c.name,m.role,m.joined FROM members m JOIN companies c ON m.company=c.id WHERE m.user_id=? AND c.deleted IS NULL',
          u.id,
        ),
      },
    }
  })
  for (const company of [true, false]) {
    const path = company ? team : accountPath
    const purpose = company ? 'owner-delete' : 'account-delete'
    function target(req: FastifyRequest, u: User) {
      if (company) {
        const { c } = member(db, req, ['owner'])
        ensure(
          z.object({ slug: slugSchema }).parse(req.body).slug === c.slug,
          'Введите точный адрес компании.',
        )
        return c
      }
      ensure(
        !db.one("SELECT 1 FROM members WHERE user_id=? AND role='owner'", u.id),
        'Передайте владение или удалите свои компании.',
        409,
      )
      return undefined
    }
    app.post(path + '/code', async (req) => {
      const u = await currentUser(db, req),
        c = target(req, u)
      return sendCode(db, {
        purpose,
        subject: u.id,
        tenant: c?.id || '',
        address: u.email,
        ip: req.ip,
        context: { changed: u.changed },
      })
    })
    app.post(path + '/delete', async (req, res) => {
      const d = authorize.parse(req.body)
      const u = await currentUser(db, req),
        company = target(req, u)
      const { c } = checkCode(db, d.id, d.code, purpose, company?.id || '', u.id, u.email)
      ensure(
        db.open<{ changed: number }>(c.context, 'context:' + c.id).changed === u.changed,
        'Подтвердите новый контакт',
        409,
      )
      return db.tx(() => {
        consume(db, c.id)
        if (company) return { id: forgetCompany(db, company, u.id) }
        logout(db, res, session(db, req), true)
        return { id: forgetUser(db, u) }
      })
    })
  }
}
