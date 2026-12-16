import { Resolver } from 'node:dns/promises'
import { connect } from 'node:tls'
import { createServer } from 'node:http'
import { domainToASCII } from 'node:url'
import { isIP } from 'node:net'
import type { FastifyInstance } from 'fastify'
import ipaddr from 'ipaddr.js'
import { z } from 'zod'
import { DB, ensure, Failure, type Company } from './db'
import { access, rememberIdentity } from './access'
import { day, hour, minute, token } from './config'
import { member } from './identity'
import { release } from './pricing'

const path = '/api/team/:company/domains'
const duration = 6 * hour
type Claim = {
  host: string
  company: string
  challenge: string
  created: number
  checked: number | null
  error: string | null
  checking: number
}
type Domain = {
  host: string
  company: string
  verified: number | null
  tls: number | null
  error: string | null
  is_primary: number
}
export function normalizeDomain(raw: string) {
  const v = raw.trim().toLowerCase().replace(/\.$/, '')
  ensure(!/[\\/%@:#?\s]/.test(v), 'Укажите только доменное имя без протокола и пути')
  const host = domainToASCII(v)
  ensure(
    host.length <= 253 &&
      !isIP(host) &&
      /^(?:(?!-)[a-z0-9-]{1,63}(?<!-)\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(host),
    'Укажите полное доменное имя',
  )
  return host
}
function customDomain(db: DB, raw: string) {
  const host = normalizeDomain(raw)
  ensure(
    host !== db.cfg.url.hostname &&
      host !== db.cfg.dnsTarget &&
      !host.endsWith('.' + db.cfg.url.hostname),
    'Адрес сервиса использовать нельзя',
  )
  return host
}
export function primaryUrl(db: DB, c: Company) {
  const domain = db.value<string>(
    'SELECT host FROM domains WHERE company=? AND is_primary=1 AND verified>? AND tls>?',
    c.id,
    db.now - day,
    db.now,
  )
  return domain ? 'https://' + domain : serviceUrl(db, c)
}
export function serviceUrl(db: DB, c: Company) {
  return db.cfg.local
    ? db.cfg.url.origin + '/s/' + c.slug
    : db.cfg.url.protocol + '//' + c.slug + '.' + db.cfg.url.host
}
export function tenantForHost(db: DB, domain: string) {
  const suffix = '.' + db.cfg.url.hostname
  if (domain.endsWith(suffix))
    return db.value<string>(
      'SELECT id FROM companies WHERE slug=? AND deleted IS NULL',
      domain.slice(0, -suffix.length),
    )
  return db.value<string>(
    'SELECT company FROM domains WHERE host=? AND verified>? AND tls>?',
    domain,
    db.now - day,
    db.now,
  )
}
export function certificateAllowed(db: DB, domain: string) {
  if (db.cfg.local || !domain) return false
  let host = ''
  try {
    host = normalizeDomain(domain)
  } catch {
    return false
  }
  if (host === db.cfg.url.hostname || host === db.cfg.dnsTarget) return true
  const suffix = '.' + db.cfg.url.hostname
  if (host.endsWith(suffix)) return !!tenantForHost(db, host)
  return !!db.one(
    'SELECT 1 FROM domains d JOIN companies c ON c.id=d.company WHERE host=? AND c.deleted IS NULL AND verified>?',
    host,
    db.now - day,
  )
}
export function certificateServer(db: DB) {
  if (!db.cfg.certPort || db.cfg.local) return
  const app = createServer((req, res) => {
    let ok = false
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      ok =
        req.method === 'GET' &&
        url.pathname === '/ask' &&
        certificateAllowed(db, url.searchParams.get('domain') || '')
    } catch {}
    res.writeHead(ok ? 200 : 403, { 'Cache-Control': 'no-store' })
    res.end()
  })
  app.listen(db.cfg.certPort, '127.0.0.1')
  return app
}
export type Probes = {
  resolve: (host: string, target: string, proof: string) => Promise<string>
  certificate: (host: string, ip: string) => Promise<number>
}
export const realProbes: Probes = {
  async resolve(host, target, proof) {
    const dns = new Resolver({ timeout: 3000, tries: 2 })
    const txt = await dns.resolveTxt('_forma.' + host).catch(() => [])
    ensure(
      txt.some((values) => values.join('') === proof),
      'Не найдена точная TXT-запись подтверждения. Проверьте имя и дождитесь обновления DNS.',
    )
    const addresses = async (name: string) => [
      ...(await dns.resolve4(name).catch(() => [])),
      ...(await dns.resolve6(name).catch(() => [])),
    ]
    const [alias, origin, remote] = await Promise.all([
      dns.resolveCname(host).catch(() => []),
      addresses(target),
      addresses(host),
    ])
    const valid =
      remote.length &&
      remote.every(
        (a) =>
          ipaddr.process(a).range() === 'unicast' &&
          origin.some((b) => ipaddr.process(b).toString() === ipaddr.process(a).toString()),
      )
    ensure(
      valid && (!alias.length || alias.some((a) => a.toLowerCase().replace(/\.$/, '') === target)),
      'Адрес не указывает на Forma. Проверьте CNAME или ALIAS, записи A и AAAA.',
    )
    return remote[0]
  },
  async certificate(host, ip) {
    return new Promise<number>((resolve, reject) => {
      const socket = connect(
        { host: ip, port: 443, servername: host, rejectUnauthorized: true, timeout: 8500 },
        () => {
          const expires = Date.parse(socket.getPeerCertificate().valid_to)
          socket.end()
          if (!socket.authorized || !Number.isFinite(expires)) reject(Error('certificate'))
          else resolve(expires)
        },
      )
      socket.once('timeout', () => socket.destroy(Error('timeout')))
      socket.once('error', reject)
    })
  },
}
function expire(db: DB, r: Claim, message: string, dns: boolean) {
  if (
    !db.run(
      'UPDATE domain_requests SET checked=?,error=?,checking=0 WHERE host=? AND company=? AND challenge=?',
      db.now,
      message,
      r.host,
      r.company,
      r.challenge,
    ).changes
  )
    return
  const old = db.one<Domain>('SELECT * FROM domains WHERE host=? AND company=?', r.host, r.company)
  if (old) {
    db.run(
      'UPDATE domains SET verified=CASE WHEN ? THEN NULL ELSE verified END,tls=NULL,checked=?,error=? WHERE host=? AND company=?',
      +dns,
      db.now,
      message,
      r.host,
      r.company,
    )
    if (!r.error || old.tls) {
      db.notice(r.company, 'Домен требует проверки', r.host + ' · ' + message, 'domains', true)
      db.notice(null, 'Проверка HTTPS и DNS', r.host + ' · ' + message, 'ops')
      db.audit(r.company, 'system', 'domain.offline', r.host, message)
    }
  }
}

export async function inspectDomain(db: DB, company: string, host: string, probes = realProbes) {
  const start = db.now
  const row = db.one<Claim>(
    'UPDATE domain_requests SET checking=? WHERE host=? AND company=? AND checking<=? RETURNING *',
    db.now + minute,
    host,
    company,
    db.now,
  )
  ensure(row, 'Проверка уже запущена или домен отвязан', 409)
  let dns = false
  try {
    const ip = await probes.resolve(host, db.cfg.dnsTarget, row.challenge)
    db.tx(() => {
      ensure(
        db.one(
          'SELECT 1 FROM domain_requests WHERE company=? AND host=? AND challenge=?',
          company,
          host,
          row.challenge,
        ),
        'Заявка на домен отозвана',
        410,
      )
      const c = db.company(company)
      const current = db.one<Domain>('SELECT * FROM domains WHERE host=?', host)
      if (current && current.company !== company) {
        ensure(
          !current.verified || current.verified <= db.now - day,
          'Адрес уже подключён. Для переноса отвяжите его в прежнем кабинете.',
          409,
        )
        db.run('DELETE FROM domains WHERE host=?', host)
        db.run('DELETE FROM domain_requests WHERE company=? AND host=?', current.company, host)
        db.audit(current.company, 'system', 'domain.lost', host, 'Подтверждена смена владельца адреса')
        db.notice(
          current.company,
          'Домен отвязан',
          host + ' · прежнее подтверждение потеряло силу',
          'domains',
          true,
        )
      }
      db.run(
        `INSERT INTO domains(host,company,challenge,verified,created,checked) VALUES(?,?,?,?,?,?)
        ON CONFLICT(host) DO UPDATE SET verified=excluded.verified,challenge=excluded.challenge`,
        host,
        company,
        row.challenge,
        db.now,
        db.now,
        db.now,
      )
      if (!current?.verified || current.company !== company) {
        rememberIdentity(db, c, 'domain', host)
        db.audit(company, 'system', 'domain.verified', host, 'Владение и маршрут подтверждены')
      }
    })
    dns = true
    const tls = await probes.certificate(host, ip)
    ensure(tls > db.now, 'Срок сертификата истёк. Проверьте автоматическое обновление.')
    db.tx(() => {
      if (
        !db.run(
          'UPDATE domains SET tls=?,checked=?,error=NULL WHERE host=? AND company=? AND challenge=?',
          tls,
          db.now,
          host,
          company,
          row.challenge,
        ).changes
      )
        return
      db.run(
        'UPDATE domain_requests SET checked=?,error=NULL,checking=0 WHERE host=? AND company=? AND challenge=?',
        db.now,
        host,
        company,
        row.challenge,
      )
      if (
        tls < db.now + 14 * day &&
        !db.one(
          "SELECT 1 FROM notices WHERE title='Истекает сертификат' AND body=? AND created>?",
          host,
          db.now - day,
        )
      )
        db.notice(null, 'Истекает сертификат', host, 'ops')
    })
    db.metric(company, 'domain', db.now - start)
  } catch (e) {
    const message =
      e instanceof Failure
        ? e.message
        : dns
          ? 'Ожидается HTTPS. Проверьте сертификат и повторите проверку.'
          : 'Сервис DNS не ответил. Повторите проверку.'
    db.tx(() => expire(db, row, message, !dns))
    db.metric(company, 'domain', db.now - start, true)
  }
}
export async function domainCycle(db: DB, probes = realProbes) {
  if (db.cfg.local && probes === realProbes) return
  const list = db.all<Claim>(
    `SELECT r.* FROM domain_requests r JOIN domains d ON r.host=d.host AND r.company=d.company
    JOIN companies c ON c.id=d.company WHERE c.deleted IS NULL AND c.blocked=0 AND checking<=? AND
    (r.checked IS NULL OR r.checked<=? OR (r.error IS NOT NULL AND r.checked<=?)) ORDER BY r.checked LIMIT 8`,
    db.now,
    db.now - duration,
    db.now - 15 * minute,
  )
  await Promise.allSettled(list.map((r) => inspectDomain(db, r.company, r.host, probes)))
}

export function domainData(db: DB, c: Company) {
  const site = c.published ? release(db, c).site : null
  return {
    service: serviceUrl(db, c),
    target: db.cfg.dnsTarget,
    main: primaryUrl(db, c),
    now: db.now,
    domains: db.all<Claim & Domain>(
      `SELECT r.host,r.challenge,r.created,r.checked,r.error,r.checking,d.verified,d.tls,d.is_primary FROM domain_requests r
      LEFT JOIN domains d ON r.host=d.host AND r.company=d.company WHERE r.company=? ORDER BY r.created`,
      c.id,
    ),
    embeds: site?.embeds || [],
    widgets: site?.widgets?.map((w) => ({ id: w.id, name: w.name })) || [],
    products: site?.products.map((p) => ({ id: p.id, name: p.name, sku: p.sku })) || [],
    rooms:
      site?.blocks.filter((b) => b.kind === 'rooms').map((b) => ({ id: b.id, title: b.title })) || [],
    checks: db.all<{ origin: string; checked: number }>(
      'SELECT origin,checked FROM connections WHERE company=?',
      c.id,
    ),
  }
}
export function domainRoutes(app: FastifyInstance, db: DB) {
  app.get(path, async (req) => domainData(db, member(db, req, ['owner']).c))
  app.post(path, async (req) => {
    const { c, user } = member(db, req, ['owner'])
    const d = z
      .object({ action: z.enum(['add', 'check', 'detach', 'main', 'reset']), host: z.string().max(255) })
      .parse(req.body)
    const host = d.action === 'reset' ? '' : customDomain(db, d.host)
    if (d.action === 'check') {
      db.limit('domain-check:' + c.id, 30, hour)
      ensure(
        db.one('SELECT 1 FROM domain_requests WHERE company=? AND host=?', c.id, host),
        'Домен не найден',
        404,
      )
      if (!db.cfg.local) await inspectDomain(db, c.id, host)
      else
        db.run(
          "UPDATE domain_requests SET checked=?,error='Локальный режим. Проверка публичного DNS выполняется на HTTPS-стенде.' WHERE host=? AND company=?",
          db.now,
          host,
          c.id,
        )
    } else
      db.tx(() => {
        if (d.action === 'add') {
          ensure(access(db, c).edit, 'Подключение новых адресов ограничено', 403)
          ensure(
            db.value('SELECT count(*) FROM domain_requests WHERE company=?', c.id) < 10,
            'Допускается до десяти адресов',
          )
          ensure(
            db.run(
              'INSERT OR IGNORE INTO domain_requests(host,company,challenge,created) VALUES(?,?,?,?)',
              host,
              c.id,
              'forma-verification=' + token(),
              db.now,
            ).changes,
            'Домен уже добавлен',
            409,
          )
        }
        if (d.action === 'detach') {
          ensure(
            db.run('DELETE FROM domain_requests WHERE company=? AND host=?', c.id, host).changes,
            'Адрес не найден',
            404,
          )
          db.run('DELETE FROM domains WHERE company=? AND host=?', c.id, host)
        }
        if (d.action === 'main' || d.action === 'reset') {
          if (host) ensure(tenantForHost(db, host) === c.id, 'Сначала подтвердите домен и HTTPS', 409)
          db.run('UPDATE domains SET is_primary=0 WHERE company=?', c.id)
          if (host) db.run('UPDATE domains SET is_primary=1 WHERE company=? AND host=?', c.id, host)
        }
        db.audit(c.id, user.id, 'domain.' + d.action, host || c.slug, 'Управление адресами сайта')
      })
    return domainData(db, member(db, req, ['owner']).c)
  })
  app.post('/api/store/:slug/connected', async (req) => {
    const { slug } = z.object({ slug: z.string() }).parse(req.params)
    const id = db.value<string>('SELECT id FROM companies WHERE slug=? AND deleted IS NULL', slug)
    ensure(id && (!req.storefront || req.storefront === id), 'Сайт не найден', 404)
    const c = db.company(id)
    const { origin } = z.object({ origin: z.string().max(255) }).parse(req.body)
    ensure(
      access(db, c).visible && release(db, c).site.embeds.includes(origin),
      'Встраивание для этого источника не разрешено',
      403,
    )
    db.run(
      'INSERT INTO connections VALUES(?,?,?) ON CONFLICT(company,origin) DO UPDATE SET checked=excluded.checked',
      id,
      origin,
      db.now,
    )
    return { ok: true }
  })
}
