import { z } from 'zod'
import type { Config } from './config'
import { DB, ensure, json } from './db'
import { hour, uid } from './config'

// The gateway never persists a raw provider response, card data or Basic credentials.
export type Resource = 'payments' | 'refunds' | 'payment_methods'
export type Create = { id: string; body: Record<string, unknown> }
export type Gateway = { request: (resource: Resource, operation: Create | string) => Promise<Remote> }
export const externalId = z.string().regex(/^[A-Za-z0-9_-]{1,90}$/)
const receiptState = z.enum(['pending', 'succeeded', 'canceled'])
export const remoteSchema = z.object({
  id: externalId,
  status: z.string().max(64),
  test: z.boolean().optional(),
  paid: z.boolean().optional(),
  amount: z.object({ currency: z.string(), value: z.string() }).optional(),
  refunded_amount: z.object({ currency: z.string(), value: z.string() }).optional(),
  recipient: z.object({ account_id: z.string() }).optional(),
  holder: z.object({ account_id: z.string() }).optional(),
  payment_id: externalId.optional(),
  saved: z.boolean().optional(),
  payment_method: z.object({ id: externalId.optional(), saved: z.boolean().optional() }).optional(),
  metadata: z
    .object({
      invoice: z.string().optional(),
      company: z.string().optional(),
      policy: z.string().optional(),
    })
    .optional(),
  confirmation: z.object({ confirmation_url: z.string().max(3000).optional() }).optional(),
  cancellation_details: z.object({ reason: z.string().max(90).optional() }).optional(),
  expires_at: z.string().optional(),
  captured_at: z.string().optional(),
  created_at: z.string().optional(),
  receipt_registration: receiptState.optional(),
})
export type Remote = z.infer<typeof remoteSchema>
export class Declined extends Error {}
export class Inconsistent extends Error {}
export const amountOf = (kopecks: number) => ({ currency: 'RUB', value: (kopecks / 100).toFixed(2) })
export function amountEquals(value: Remote['amount'], expected: number) {
  return (
    !!value &&
    value.currency === 'RUB' &&
    /^\d{1,12}(?:\.\d{1,2})?$/.test(value.value) &&
    Math.round(Number(value.value) * 100) === expected
  )
}
export function checkoutUrl(cfg: Config, remote: Remote) {
  const destination = remote.confirmation?.confirmation_url
  if (!destination) return null
  let url: URL
  try {
    url = new URL(destination)
  } catch {
    throw new Inconsistent()
  }
  if (url.username || url.password) throw new Inconsistent()
  if (
    cfg.payment === 'local' &&
    cfg.local &&
    url.origin === cfg.url.origin &&
    url.pathname === '/payment/local'
  )
    return url.href
  if (url.protocol !== 'https:' || url.port || !/(^|\.)(yoomoney|yookassa)\.ru$/.test(url.hostname))
    throw new Inconsistent()
  return url.href
}
export function yoo(cfg: Config, http: typeof fetch = fetch): Gateway {
  if (!['test', 'live'].includes(cfg.payment) || !cfg.shop || !cfg.shopSecret)
    throw Error('ЮKassa не настроена')
  const authorization = 'Basic ' + Buffer.from(cfg.shop + ':' + cfg.shopSecret).toString('base64')
  return {
    async request(resource, operation) {
      const create = typeof operation !== 'string'
      const path =
        'https://api.yookassa.ru/v3/' + resource + (create ? '' : '/' + externalId.parse(operation))
      const result = await http(path, {
        method: create ? 'POST' : 'GET',
        headers: {
          authorization,
          accept: 'application/json',
          ...(create ? { 'Content-Type': 'application/json', 'Idempotence-Key': operation.id } : {}),
        },
        body: create ? json(operation.body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      })
      if (!result.ok) {
        await result.body?.cancel()
        if (create && [400, 401, 403, 404, 405, 422].includes(result.status)) throw new Declined()
        throw Error('Нет однозначного ответа провайдера')
      }
      const remote = remoteSchema.safeParse(await result.json())
      if (!remote.success || (!create && remote.data.id !== operation)) throw new Inconsistent()
      return remote.data
    },
  }
}
export function shopId(db: DB) {
  return db.cfg.payment === 'local' ? 'local' : db.cfg.shop || ''
}
export function returnUrl(db: DB, company: string) {
  return db.cfg.url.origin + '/app?company=' + company + '&tab=billing'
}
export type Receipt = {
  customer: { email: string }
  tax_system_code?: number
  items: {
    description: string
    quantity: string
    amount: ReturnType<typeof amountOf>
    vat_code: number
    payment_mode: string
    payment_subject: string
  }[]
}
export function receipt(
  cfg: Config,
  email: string,
  amount: number,
  description: string,
): Receipt | undefined {
  if (cfg.receipt !== 'provider') return
  ensure(cfg.vat && cfg.receiptMode && cfg.receiptSubject, 'Параметры чека не согласованы', 409)
  return {
    customer: { email },
    tax_system_code: cfg.tax,
    items: [
      {
        description: description.slice(0, 128),
        quantity: '1.00',
        amount: amountOf(amount),
        vat_code: cfg.vat,
        payment_subject: cfg.receiptSubject,
        payment_mode: cfg.receiptMode,
      },
    ],
  }
}
function requireLocal(db: DB) {
  ensure(db.cfg.local && db.cfg.payment === 'local', 'Недоступно', 404)
}
export function simulate(db: DB, id: string, success: boolean) {
  requireLocal(db)
  const row = db.one('SELECT * FROM simulation WHERE id=?', id)
  ensure(row, 'Локальная операция не найдена', 404)
  const r = remoteSchema.parse(JSON.parse(row.body))
  if (r.status !== 'pending') return r
  if (r.expires_at && Date.parse(r.expires_at) <= db.now) success = false
  if (row.kind === 'payments') {
    r.status = success ? 'succeeded' : 'canceled'
    r.paid = success
    if (success) r.captured_at = new Date(db.now).toISOString()
    else r.cancellation_details = { reason: 'canceled_by_user' }
  } else if (row.kind === 'payment_methods') {
    r.saved = success
    r.status = success ? 'active' : 'inactive'
  } else r.status = success ? 'succeeded' : 'canceled'
  delete r.confirmation
  db.run('UPDATE simulation SET body=? WHERE id=?', json(r), id)
  return r
}
export function gateway(db: DB): Gateway {
  if (db.cfg.payment !== 'local') return yoo(db.cfg)
  requireLocal(db)
  return {
    async request(kind, op) {
      const existing =
        typeof op === 'string'
          ? db.one('SELECT * FROM simulation WHERE external=? AND kind=?', op, kind)
          : db.one('SELECT * FROM simulation WHERE id=? AND kind=?', op.id, kind)
      if (existing) {
        const remote = remoteSchema.parse(JSON.parse(existing.body))
        if (remote.status === 'pending' && remote.expires_at && Date.parse(remote.expires_at) <= db.now)
          return simulate(db, existing.id, false)
        return remote
      }
      if (typeof op === 'string') throw new Inconsistent()
      const { id, body } = op
      const external = uid()
      const remote = remoteSchema.parse({
        id: external,
        status: 'pending',
        metadata: body.metadata,
        test: true,
        amount: body.amount,
        recipient: { account_id: 'local' },
        holder: { account_id: 'local' },
        created_at: new Date(db.now).toISOString(),
        expires_at: new Date(db.now + hour).toISOString(),
        confirmation: body.confirmation
          ? {
              confirmation_url:
                db.cfg.url.origin +
                '/payment/local?company=' +
                String((body.metadata as { company: string }).company) +
                '&id=' +
                id,
            }
          : undefined,
        payment_method:
          kind === 'payments'
            ? {
                id: body.payment_method_id || uid(),
                saved: !!(body.payment_method_id || body.save_payment_method),
              }
            : undefined,
        payment_id: body.payment_id,
      })
      db.run('INSERT INTO simulation VALUES(?,?,?,?)', id, external, kind, json(remote))
      if (kind === 'refunds' || body.payment_method_id) return simulate(db, id, true)
      return remote
    },
  }
}
