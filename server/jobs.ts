import { createHmac } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { request } from 'node:https'
import ipaddr from 'ipaddr.js'
import { createTransport } from 'nodemailer'
import { DB, ensure, json, Failure, decode } from './db'
import { access } from './access'
import { spendSms } from './budget'
import { minute, uid, day } from './config'
import type { Draft } from '../src/platform/schema'

export type Job = {
  id: string
  type: string
  company: string | null
  payload: string
  created: number
  attempts: number
  lease: string
  state: string
  challenge?: string | null
}
export type Handler = (db: DB, job: Job) => Promise<void>
type Message = {
  address: string
  title: string
  body?: string
  code?: string
  expires?: number
  challenge?: string
  invite?: string
  crm?: { lead: string; project: string; url: string }
}
type Integration = { crm?: boolean; webhook: string; secret: string; chat: string }
export const jobData = <T>(db: DB, j: Job) => db.open<T>(j.payload, 'job:' + j.id)
export function integrations(db: DB, company: string): Integration {
  const c = db.company(company)
  return c.integrations
    ? db.open<Integration>(c.integrations, 'webhook:' + company)
    : { webhook: '', secret: '', chat: '' }
}
export function recipient(db: DB, company: string, owner = false) {
  if (!owner) {
    const preferred = decode<Draft>(db.company(company).draft).notify.toLowerCase()
    const active = db.value<string>(
      'SELECT email FROM users u JOIN members m ON m.user_id=u.id WHERE m.company=? AND u.email=? AND u.email_ok=1',
      company,
      preferred,
    )
    if (active) return active
  }
  return db.value<string>(
    "SELECT email FROM users u JOIN members m ON m.user_id=u.id WHERE m.company=? AND m.role='owner' AND email_ok=1",
    company,
  )
}
export function channelId(db: DB, company: string, type: string) {
  const cfg = integrations(db, company)
  const address = type === 'webhook' ? cfg.webhook : type === 'telegram' ? cfg.chat : ''
  return address ? db.hash('channel:' + company + ':' + type, address) : ''
}
export function notify(
  db: DB,
  company: string,
  title: string,
  body: string,
  link: string,
  owner = false,
  external = false,
  ref?: { lead: string; project: string },
) {
  const c = db.company(company)
  db.notice(company, title, body, link, owner)
  const address = recipient(db, company, owner)
  const mail = address
    ? db.enqueue(company, 'mail', {
        address,
        title,
        body: body + ' ' + db.cfg.url.origin + '/app?company=' + company + '&tab=' + link,
        member: true,
        owner,
      })
    : null
  const connections = integrations(db, company)
  if (external && connections.webhook)
    db.enqueue(company, 'webhook', {
      title,
      body,
      channel: channelId(db, company, 'webhook'),
      crm:
        connections.crm && ref
          ? {
              ...ref,
              url: db.cfg.url.origin + '/app?company=' + company + '&tab=leads#lead-' + ref.lead,
            }
          : undefined,
    })
  if (external && connections.chat)
    db.enqueue(company, 'telegram', { title, body, channel: channelId(db, company, 'telegram') })
  return mail
}

export async function safeAddress(url: string) {
  const u = new URL(url)
  ensure(
    u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      !u.hash &&
      u.hostname.includes('.') &&
      u.hostname.length <= 253,
    'Укажите публичный HTTPS-адрес без логина и нестандартного порта',
  )
  const ips = await lookup(u.hostname, { all: true, verbatim: true })
  ensure(
    ips.length && ips.every((ip) => ipaddr.process(ip.address).range() === 'unicast'),
    'Адрес должен быть публичным',
  )
  return { url: u, ip: ips[0] }
}
export function webhookPayload(db: DB, job: Job) {
  const { title, body, crm } = jobData<Message>(db, job)
  return json({ id: job.id, company: job.company, created: job.created, title, body, crm })
}
export function webhookHeaders(secret: string, data: string, now: number) {
  const stamp = String(now)
  const signature = createHmac('sha256', secret)
    .update(stamp + '.' + data)
    .digest('hex')
  return {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(data),
    'X-Forma-Time': stamp,
    'X-Forma-Signature': 'sha256=' + signature,
  }
}
export async function postSigned(url: string, secret: string, data: string, now: number) {
  const target = await safeAddress(url)
  await new Promise<void>((ok, reject) => {
    const req = request(
      target.url,
      {
        method: 'POST',
        agent: false,
        signal: AbortSignal.timeout(8000),
        family: target.ip.family,
        lookup: (_hostname, _options, cb) => cb(null, target.ip.address, target.ip.family),
        headers: webhookHeaders(secret, data, now),
      },
      (res) => {
        const successful = res.statusCode && res.statusCode >= 200 && res.statusCode < 300
        res.destroy()
        if (successful) ok()
        else reject(new Error('webhook'))
      },
    )
    req.on('error', reject)
    req.end(data)
  })
}

async function deliver(db: DB, job: Job) {
  const data = jobData<Message & { member?: boolean; owner?: boolean }>(db, job)
  const cfg = db.cfg
  if (cfg.local) {
    db.run(
      'INSERT OR IGNORE INTO inbox VALUES(?,?,?)',
      job.id,
      db.seal({ ...data, type: job.type }, 'inbox:' + job.id),
      data.expires || db.now + day,
    )
    return
  }
  const text = data.code
    ? 'Forma. Код подтверждения ' + data.code + '. Никому его не сообщайте.'
    : data.body || data.title
  switch (job.type) {
    case 'sms': {
      ensure(cfg.sms, 'Не настроен SMS.RU')
      const r = await fetch('https://sms.ru/sms/send', {
        method: 'POST',
        body: new URLSearchParams({ api_id: cfg.sms, to: data.address.slice(1), msg: text, json: '1' }),
        signal: AbortSignal.timeout(8000),
        redirect: 'error',
      })
      const answer = (await r.json()) as { sms?: Record<string, { status_code: number }> }
      ensure(
        r.ok && Number(answer.sms?.[data.address.slice(1)]?.status_code) === 100,
        'SMS.RU не подтвердил приём сообщения',
      )
      break
    }
    case 'mail': {
      ensure(cfg.smtp && cfg.from, 'Не настроена почта')
      const url = new URL(cfg.smtp)
      ensure(['smtp:', 'smtps:'].includes(url.protocol), 'Неверный протокол почты')
      const secure = url.protocol === 'smtps:'
      const transport = createTransport({
        host: url.hostname,
        port: Number(url.port) || (secure ? 465 : 587),
        secure,
        auth: url.username
          ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) }
          : undefined,
        connectionTimeout: 8000,
        socketTimeout: 10000,
        requireTLS: true,
        disableUrlAccess: true,
        disableFileAccess: true,
      })
      const sent = await transport.sendMail({
        from: cfg.from,
        to: data.address,
        subject: data.title,
        text,
        messageId: '<' + job.id + '@' + cfg.url.hostname + '>',
      })
      ensure(sent.accepted.length, 'Почтовый сервер отклонил сообщение')
      break
    }
    case 'telegram': {
      const { chat } = integrations(db, job.company!)
      if (!chat) return
      ensure(cfg.telegram, 'Не настроен Telegram')
      const r = await fetch('https://api.telegram.org/bot' + cfg.telegram + '/sendMessage', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: json({ text: data.title + '\n' + text, chat_id: chat, protect_content: true }),
        signal: AbortSignal.timeout(8000),
        redirect: 'error',
      })
      ensure(r.ok && ((await r.json()) as { ok: boolean }).ok, 'Telegram не подтвердил доставку')
      break
    }
    case 'webhook': {
      const { webhook, secret } = integrations(db, job.company!)
      if (webhook) await postSigned(webhook, secret, webhookPayload(db, job), db.now)
      break
    }
    default:
      throw new Error('unknown job')
  }
}

export const deliveryHandlers: Record<string, Handler> = {
  mail: deliver,
  sms: deliver,
  telegram: deliver,
  webhook: deliver,
}
function relevant(db: DB, j: Job) {
  if (j.company && db.value('SELECT deleted FROM companies WHERE id=?', j.company)) return false
  if (j.challenge) {
    const row = db.one(
      'SELECT purpose FROM challenges WHERE id=? AND tenant=? AND used IS NULL AND verified IS NULL AND expires>?',
      j.challenge,
      j.company || '',
      db.now,
    )
    if (!row) return false
    if (row.purpose === 'lead' && (!j.company || !access(db, db.company(j.company)).accepting))
      return false
  }
  if (j.type === 'sms') return !!j.challenge
  if (j.type === 'webhook' || j.type === 'telegram') {
    const { channel, crm } = jobData<Message & { channel?: string }>(db, j)
    if (
      crm &&
      (!j.company ||
        !integrations(db, j.company).crm ||
        !db.one(
          'SELECT 1 FROM projects WHERE company=? AND id=? AND lead=?',
          j.company,
          crm.project,
          crm.lead,
        ))
    )
      return false
    return (
      !!j.company &&
      !!channel &&
      !db.company(j.company).blocked &&
      channel === channelId(db, j.company, j.type)
    )
  }
  if (j.type === 'mail') {
    const data = jobData<Message & { member?: boolean; owner?: boolean }>(db, j)
    if (
      data.invite &&
      !db.one(
        'SELECT 1 FROM invites WHERE id=? AND company=? AND revoked IS NULL AND used IS NULL AND expires>?',
        data.invite,
        j.company,
        db.now,
      )
    )
      return false
    if (
      data.member &&
      !db.one(
        "SELECT 1 FROM members m JOIN users u ON u.id=m.user_id WHERE m.company=? AND u.email=? AND u.email_ok=1 AND (?=0 OR m.role='owner')",
        j.company,
        data.address,
        Number(!!data.owner),
      )
    )
      return false
    const renewal = db.one<{ generation: number; period_end: number; kind: string }>(
      'SELECT generation,period_end,kind FROM renewal_notices WHERE mail=?',
      j.id,
    )
    if (renewal && renewal.kind === 'auto') {
      const c = db.company(j.company!)
      if (
        !c.auto ||
        c.auth_generation !== renewal.generation ||
        c.paid_until !== renewal.period_end ||
        c.paid_until <= db.now
      )
        return false
    }
  }
  return true
}

export async function runJobs(
  db: DB,
  handlers = deliveryHandlers,
  max = 20,
  lane: 'all' | 'codes' | 'regular' = 'all',
) {
  let count = 0
  const filter =
    lane === 'codes' ? 'AND challenge IS NOT NULL' : lane === 'regular' ? 'AND challenge IS NULL' : ''
  while (count < max) {
    const j = db.one<Job>(
      `UPDATE jobs SET state='running',due=?,lease=?,attempts=attempts+1 WHERE id=(
      SELECT id FROM jobs WHERE state IN ('queued','running') AND due<=? ${filter}
      ORDER BY (challenge IS NOT NULL) DESC,due,created LIMIT 1
    ) RETURNING *`,
      db.now + 2 * minute,
      uid(),
      db.now,
    )
    if (!j) break
    count++
    const start = db.now
    const metric = j.challenge ? 'code:' + j.type : j.type
    try {
      ensure(Object.hasOwn(handlers, j.type), 'Не найден обработчик')
      if (!relevant(db, j)) {
        db.run(
          "UPDATE jobs SET state='skipped',last_error='Задание утратило актуальность',done=?,payload='',lease=NULL WHERE id=? AND lease=?",
          db.now,
          j.id,
          j.lease,
        )
        continue
      }
      db.metric(j.company || '', 'delay:' + metric, Math.max(0, start - j.created))
      if (j.type === 'sms') spendSms(db, j.company)
      await handlers[j.type](db, j)
      db.run(
        "UPDATE jobs SET state='done',last_error=NULL,done=?,payload='',lease=NULL WHERE id=? AND lease=?",
        db.now,
        j.id,
        j.lease,
      )
      db.metric(j.company || '', 'job:' + metric, db.now - start)
    } catch (error) {
      const reason = error instanceof Failure ? error.message : 'Нет подтверждения от сервиса'
      const final =
        j.attempts >= 5 ||
        (j.type === 'sms' && (j.attempts >= 2 || (error instanceof Failure && error.status === 429)))
      const result = db.run(
        'UPDATE jobs SET state=?,last_error=?,due=?,lease=NULL WHERE id=? AND lease=?',
        final ? 'failed' : 'queued',
        reason,
        db.now + Math.min(3600, 5 ** j.attempts) * 1000,
        j.id,
        j.lease,
      )
      if (result.changes && final) {
        db.notice(null, 'Сбой задания ' + j.type, reason, 'ops')
        if (
          j.company &&
          !j.challenge &&
          db.one('SELECT 1 FROM companies WHERE id=? AND deleted IS NULL', j.company)
        )
          db.notice(
            j.company,
            'Сбой уведомления',
            j.type + ' · ' + reason + '. Проверьте подключение и список заявок.',
            'connections',
            true,
          )
      }
      db.metric(j.company || '', 'job:' + metric, db.now - start, true)
    }
  }
  return count
}
export function localInbox(db: DB) {
  ensure(db.cfg.local, 'Локальный ящик выключен', 403)
  return db
    .all('SELECT id,data FROM inbox WHERE expires>? ORDER BY rowid DESC LIMIT 50', db.now)
    .map((row) => db.open<Message & { type: string }>(row.data, 'inbox:' + row.id))
}
