import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { activity } from './leads'
import { webhookHeaders } from './jobs'
import { DB, ensure, decode, equal } from './db'
import { member } from './identity'
import { integrations, safeAddress, recipient, channelId } from './jobs'
import { token, day } from './config'
import type { Draft, Quote } from '../src/platform/schema'
import type { Project } from '../src/core/model'
import { finishes } from '../src/core/model'
import { projectFinishes } from '../src/platform/products'

const base = '/api/team/:company'
export function reports(app: FastifyInstance, db: DB) {
  // Canonical, domain-separated callback. CRM never sets the company's financial fields.
  app.post('/api/crm/status', async (req) => {
    const id = z.string().regex(/^[a-f0-9]{32}$/)
    const { company, lead, project, status, time } = z
      .object({
        company: id,
        lead: id,
        project: id,
        status: z.enum(['accepted', 'contacted', 'scheduled', 'closed']),
        time: z.int(),
      })
      .parse(req.body)
    const c = db.company(company)
    const cfg = integrations(db, company)
    const signature = webhookHeaders(
      cfg.secret || '',
      ['status', company, lead, project, status].join('.'),
      time,
    )['X-Forma-Signature']
    ensure(
      cfg.crm &&
        cfg.webhook &&
        cfg.secret &&
        !c.blocked &&
        Math.abs(time - db.now) <= 300000 &&
        equal(signature, String(req.headers['x-forma-signature'] || '')),
      'Ответ не подтверждён',
      403,
    )
    ensure(
      db.one('SELECT id FROM projects WHERE company=? AND lead=? AND id=?', company, lead, project),
      'Нет такой версии',
      404,
    )
    const duplicate = db
      .all("SELECT data FROM activity WHERE company=? AND lead=? AND type='crm'", company, lead)
      .some((a) => {
        const v = db.open<{ status: string; project: string }>(a.data, 'lead:' + lead)
        return v.status === status && v.project === project
      })
    if (!duplicate)
      activity(db, company, lead, 'crm', 'crm', { status, project, version: project.slice(0, 8) })
    return { ok: true }
  })
  app.get(base + '/connections', async (req) => {
    const { c } = member(db, req, ['owner'])
    const { webhook, chat, crm } = integrations(db, c.id)
    return {
      webhook,
      crm: !!crm,
      chat,
      telegram: db.cfg.local || !!db.cfg.telegram,
      history: db.all(
        "SELECT id,type,created,state,due,attempts,last_error FROM jobs WHERE company=? AND type IN ('webhook','mail','telegram','sms') ORDER BY created DESC LIMIT 100",
        c.id,
      ),
    }
  })
  app.post(base + '/connections', async (req) => {
    const { c, user } = member(db, req, ['owner'])
    ensure(!c.blocked, 'Доступ ограничен', 403)
    const { webhook, chat, rotate, crm } = z
      .object({
        webhook: z.string().max(512),
        chat: z.string().regex(/^(?:-?\d{5,20})?$/),
        rotate: z.boolean(),
        crm: z.boolean().default(false),
      })
      .parse(req.body)
    const current = integrations(db, c.id)
    if (webhook) {
      const url = z.url({ protocol: /^https$/ }).parse(webhook)
      ensure(
        !new URL(url).username && !new URL(url).password && !new URL(url).hash && !new URL(url).port,
        'Укажите публичный HTTPS-адрес',
      )
      if (!db.cfg.local) await safeAddress(url)
    }
    const latest = member(db, req, ['owner']).c
    ensure(
      !latest.blocked && latest.integrations === c.integrations,
      'Условия изменились. Обновите страницу.',
      409,
    )
    const changed = rotate || webhook !== current.webhook
    const secret = changed ? token() : current.secret
    db.run(
      'UPDATE companies SET integrations=? WHERE id=?',
      db.seal({ webhook, secret, chat, crm: !!webhook && crm }, 'webhook:' + c.id),
      c.id,
    )
    db.audit(c.id, user.id, 'connections.update', c.id, 'Изменены уведомления', {
      webhook: !!webhook,
      crm: !!webhook && crm,
      telegram: !!chat,
      rotate: changed,
    })
    return { secret: changed && webhook ? secret : null }
  })
  app.post(base + '/connections/test', async (req) => {
    const { c } = member(db, req, ['owner'])
    const { channel } = z.object({ channel: z.enum(['webhook', 'telegram', 'mail']) }).parse(req.body)
    const cfg = integrations(db, c.id)
    const address = recipient(db, c.id)
    ensure(
      !c.blocked && (channel === 'mail' ? address : channel === 'webhook' ? cfg.webhook : cfg.chat),
      'Сначала сохраните подключение',
    )
    db.limit('test:' + c.id, 10, day)
    return {
      id: db.enqueue(c.id, channel, {
        title: 'Проверка Forma',
        body: 'Подключение уведомлений',
        ...(channel === 'mail' ? { address, member: true } : { channel: channelId(db, c.id, channel) }),
      }),
    }
  })
  app.post(base + '/costs', async (req) => {
    const { c, user } = member(db, req, ['owner'])
    const amount = z.int().min(0).max(100000000)
    const v = z.object({ id: z.uuid(), setup: amount, support: amount }).parse(req.body)
    ensure(v.setup + v.support > 0, 'Укажите затраты')
    db.tx(() => {
      if (
        db.run(
          'INSERT OR IGNORE INTO operating_costs VALUES(?,?,?,?,?)',
          c.id,
          v.id,
          db.now,
          v.setup,
          v.support,
        ).changes
      )
        db.audit(c.id, user.id, 'report.cost', v.id, 'Затраты компании', v)
    })
    return { ok: true }
  })
  app.get(base + '/report', async (req) => {
    const { c } = member(db, req, ['owner', 'manager'])
    const { from, to, source, product, device } = z
      .object({
        from: z.coerce.number().int().min(0).default(0),
        to: z.coerce.number().int().min(0).optional(),
        source: z.string().optional(),
        product: z.string().optional(),
        device: z.string().optional(),
      })
      .parse(req.query)
    ensure(to === undefined || from <= to, 'Начальная дата позже конечной')
    const timezone = decode<Draft>(c.draft).timezone
    type EventRow = {
      kind: string
      project: string
      session: string
      created: number
      product: string
      device: string
      source: string
      reason: string
      variant: string
      experiment: number
      actual: string
      fallback: string
    }
    // Project only report fields. Batch conversion avoids a native object crossing per event.
    const events: EventRow[] = JSON.parse(
      db.value<string>(
        `SELECT json_group_array(json_object(
    'kind',kind,'session',session,'project',project,'created',created,'product',product,
    'source',source,'device',device,'variant',variant,'reason',reason,'experiment',experiment,
    'actual',actual,'fallback',fallback)) FROM events WHERE company=? AND created BETWEEN ? AND ?
    AND (?='' OR source=?) AND (?='' OR device=?)`,
        c.id,
        from,
        to ?? db.now,
        source || '',
        source || '',
        device || '',
        device || '',
      ),
    )
    const expenses = db.one(
      'SELECT sum(setup) setup,sum(support) support FROM operating_costs WHERE company=? AND created BETWEEN ? AND ?',
      c.id,
      from,
      to ?? db.now,
    )
    const relevant = new Set(events.filter((e) => e.product === product).map((e) => e.session))
    const rows = events.filter((e) => !product || relevant.has(e.session))
    const count = (arr: typeof rows) => {
      const result: Record<string, number> = {}
      for (const row of arr) result[row.kind] = (result[row.kind] ?? 0) + 1
      return result
    }
    const distinct = (arr: typeof rows) => new Set(arr.map((x) => x.session)).size
    // Cohort by session within the selected period. Events can arrive out of order.
    const entered = new Set<string>(),
      quoted = new Set<string>(),
      accepted = new Set<string>()
    for (const e of rows) {
      if (e.kind === 'visit' || e.kind === 'editor') entered.add(e.session)
      if (e.kind === 'quote') quoted.add(e.session)
      if (e.kind === 'accepted') accepted.add(e.session)
    }
    const losses = { entered: entered.size, noQuote: 0, noLead: 0 }
    for (const session of entered) {
      if (!quoted.has(session)) losses.noQuote++
      else if (!accepted.has(session)) losses.noLead++
    }
    const experiment = c.published
    const assigned = new Map<string, string>()
    for (const e of rows)
      if (e.experiment && e.experiment === experiment) {
        const previous = assigned.get(e.session)
        assigned.set(e.session, previous !== undefined && previous !== e.variant ? '' : e.variant)
      }
    const compared = rows.filter(
      (e) => e.experiment === experiment && assigned.get(e.session) === e.variant,
    )
    const variants = ['form', 'configurator'].map((key) => {
      const list = compared.filter((x) => x.variant === key)
      return {
        key,
        sessions: distinct(list),
        accepted: distinct(list.filter((e) => e.kind === 'accepted')),
      }
    })
    const projects = db
      .all<{
        project: string
        quote: string
        contact_key: string
        source: string
        detail: string
        stage: string
        created: number
      }>(
        `SELECT l.created,p.project,p.quote,l.contact_key,l.source,l.detail,l.stage FROM projects p JOIN leads l ON l.company=p.company AND l.id=p.lead WHERE p.company=? AND p.author='customer' AND p.created BETWEEN ? AND ? AND l.deleted IS NULL AND p.id=(SELECT id FROM projects WHERE company=p.company AND lead=p.lead AND author='customer' ORDER BY created,rowid LIMIT 1)`,
        c.id,
        from,
        to ?? db.now,
      )
      .filter(
        (x) =>
          (!source || x.source === source) &&
          (!device || JSON.parse(x.detail).device === device) &&
          (!product || decode<Project>(x.project).items.some((i) => i.product === product)),
      )
    function orders(items: typeof projects) {
      const paid = items.filter((x) => x.stage === 'paid')
      const sales = paid
        .map((x) => JSON.parse(x.detail).sale)
        .filter((v): v is number => Number.isSafeInteger(v) && v > 0)
      return { orders: paid.length, priced: sales.length, sales: sales.reduce((sum, v) => sum + v, 0) }
    }
    const quotes = projects
      .map((p) => decode<Quote>(p.quote))
      .filter((q) => !q.partial && q.total !== null)
    const materials: Record<string, number> = {},
      goods = new Map<string, { name: string; id: string; count: number }>()
    for (const row of projects) {
      const q = decode<Quote>(row.quote)
      for (const [i, item] of decode<Project>(row.project).items.entries()) {
        const product = item.product!
        const current = goods.get(product) || { id: product, name: q.items[i].name, count: 0 }
        current.count++
        goods.set(product, current)
        for (const mat of projectFinishes(item)) {
          const name = finishes[mat][0]
          materials[name] = (materials[name] || 0) + 1
        }
      }
    }
    const group = (fn: (r: (typeof rows)[number]) => string) => {
      const groups = new Map<string, typeof rows>()
      for (const row of rows) {
        const key = fn(row)
        if (!key) continue
        const list = groups.get(key)
        if (list) list.push(row)
        else groups.set(key, [row])
      }
      return Array.from(groups, ([key, list]) => ({
        key,
        sessions: distinct(list),
        totals: count(list),
      }))
    }
    const details = projects.map((p) => ({ ...JSON.parse(p.detail), created: p.created }))
    const metrics = (fn: (d: (typeof details)[number]) => number | undefined) => {
      const values = details
        .map(fn)
        .filter((v): v is number => typeof v === 'number')
        .sort((a, b) => a - b)
      const n = values.length
      return {
        n,
        total: n ? values.reduce((a, b) => a + b, 0) : null,
        median: n ? (values[Math.floor(n / 2)] + values[Math.floor((n - 1) / 2)]) / 2 : null,
      }
    }
    const outcome = {
      leads: details.length,
      stages: Object.fromEntries(
        ['reached', 'qualified', 'estimate', 'measure', 'contract', 'paid', 'declined'].map((k) => [
          k,
          details.filter((x) => x.milestones?.[k]).length,
        ]),
      ),
      response: metrics((d) =>
        d.milestones?.reached ? (d.milestones.reached - d.created) / 60000 : undefined,
      ),
      preparation: metrics((d) => d.preparation),
      received: metrics((d) => d.received),
      margin: metrics((d) => d.margin),
    }
    const cache = new Map<number, string>()
    const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, dateStyle: 'short' })
    return {
      losses,
      totals: count(rows),
      sessions: distinct(rows),
      projects: new Set(rows.filter((e) => e.kind === 'quote' || e.kind === 'add').map((e) => e.project))
        .size,
      contacts: new Set(projects.map((p) => p.contact_key)).size,
      average: quotes.length
        ? Math.round(quotes.reduce((a, b) => a + b.total!, 0) / quotes.length)
        : null,
      materials,
      goods: [...goods.values()].sort((a, b) => b.count - a.count),
      variants,
      experiment,
      outcome,
      expenses,
      excluded: rows.length - compared.length,
      actual: group((e) => (e.kind === 'editor' ? e.actual : '')),
      fallback: group((e) => (e.kind === 'editor' ? e.fallback : '')),
      ...orders(projects),
      sources: Array.from(
        new Map([
          ...projects.map((p) => [p.source, { key: p.source, sessions: 0, totals: {} }] as const),
          ...group((e) => e.source).map((g) => [g.key, g] as const),
        ]).values(),
        (g) => ({ ...g, ...orders(projects.filter((p) => p.source === g.key)) }),
      ),
      devices: group((e) => e.device),
      dates: group((e) => {
        const minute = Math.floor(e.created / 60000)
        if (!cache.has(minute)) cache.set(minute, fmt.format(e.created))
        return cache.get(minute)!
      }),
      refusals: group((e) => e.reason),
    }
  })
}
