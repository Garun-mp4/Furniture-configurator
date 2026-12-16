import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { DB, ensure, decode } from './db'
import { member } from './identity'
import { integrations, safeAddress, recipient, channelId } from './jobs'
import { token, day } from './config'
import type { Draft, Quote } from '../src/platform/schema'
import type { Project } from '../src/core/model'
import { finishes } from '../src/core/model'
import { projectFinishes } from '../src/platform/products'

const base = '/api/team/:company'
export function reports(app: FastifyInstance, db: DB) {
  app.get(base + '/connections', async (req) => {
    const { c } = member(db, req, ['owner'])
    const { webhook, chat } = integrations(db, c.id)
    return {
      webhook,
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
    const { webhook, chat, rotate } = z
      .object({
        webhook: z.string().max(512),
        chat: z.string().regex(/^(?:-?\d{5,20})?$/),
        rotate: z.boolean(),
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
      db.seal({ webhook, secret, chat }, 'webhook:' + c.id),
      c.id,
    )
    db.audit(c.id, user.id, 'connections.update', c.id, 'Изменены уведомления', {
      webhook: !!webhook,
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
    const events = db
      .all<{
        kind: string
        project: string
        session: string
        created: number
        product: string
        device: string
        source: string
        reason: string
        variant: string
      }>('SELECT * FROM events WHERE company=? AND created BETWEEN ? AND ?', c.id, from, to ?? db.now)
      .filter((e) => (!source || e.source === source) && (!device || e.device === device))
    const relevant = new Set(events.filter((e) => e.product === product).map((e) => e.session))
    const rows = events.filter((e) => !product || relevant.has(e.session))
    const count = (arr: typeof rows) =>
      Object.fromEntries(
        [...new Set(arr.map((x) => x.kind))].map((k) => [k, arr.filter((e) => e.kind === k).length]),
      )
    const distinct = (arr: typeof rows) => new Set(arr.map((x) => x.session)).size
    const variants = ['form', 'configurator'].map((key) => {
      const list = rows.filter((x) => x.variant === key)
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
      }>(
        `SELECT p.project,p.quote,l.contact_key,l.source,l.detail,l.stage FROM projects p JOIN leads l ON l.company=p.company AND l.id=p.lead WHERE p.company=? AND p.author='customer' AND p.created BETWEEN ? AND ? AND l.deleted IS NULL AND p.id=(SELECT id FROM projects WHERE company=p.company AND lead=p.lead AND author='customer' ORDER BY created,rowid LIMIT 1)`,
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
    const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, dateStyle: 'short' })
    return {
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
      ...orders(projects),
      sources: Array.from(
        new Map([
          ...projects.map((p) => [p.source, { key: p.source, sessions: 0, totals: {} }] as const),
          ...group((e) => e.source).map((g) => [g.key, g] as const),
        ]).values(),
        (g) => ({ ...g, ...orders(projects.filter((p) => p.source === g.key)) }),
      ),
      devices: group((e) => e.device),
      dates: group((e) => fmt.format(e.created)),
      refusals: group((e) => e.reason),
    }
  })
}
