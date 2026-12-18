import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyReply } from 'fastify'
import cookie from '@fastify/cookie'
import files from '@fastify/static'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { DB, ensure, Failure, type Company, decode } from './db'
import { identityRoutes, teamRoutes } from './accounts'
import { continuations } from './continuation'
import { intakeRoutes, leadRoutes } from './leads'
import { reports } from './reports'
import { tenantForHost, domainRoutes, primaryUrl } from './domains'
import { serviceRoutes } from './production'
import { privacyRoutes } from './privacy'
import { mediaRoutes, mediaGrant } from './assets'
import { billingRoutes } from './billing'
import { controlRoutes } from './admin'
import { siteRoutes, resolveLink } from './sites'
import { ProductError } from '../src/platform/products'
import { release, publicSite, estimate, type Snapshot } from './pricing'
import { access } from './access'
import { day, minute } from './config'
import type { Draft } from '../src/platform/schema'

declare module 'fastify' {
  interface FastifyRequest {
    storefront: string | null
    accounted: string | null
    payloadBytes: number
  }
}
export function storefront(db: DB, req: FastifyRequest) {
  const { slug } = z.object({ slug: z.string().max(40) }).parse(req.params)
  const id = db.value<string>('SELECT id FROM companies WHERE slug=? AND deleted IS NULL', slug)
  ensure(id && (!req.storefront || req.storefront === id), 'Сайт не найден', 404)
  const c = db.company(id)
  ensure(access(db, c).visible, 'Сайт не найден', 404)
  req.accounted = c.id
  return c
}
export const siteOrigin = primaryUrl
export const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]!,
  )
function appRoutes(app: FastifyInstance, db: DB, root: string) {
  function html(res: FastifyReply, c?: Company, site?: Draft, path = '', embed = false) {
    const file = resolve(root, 'app.html')
    ensure(existsSync(file), 'Соберите приложение командой npm run build', 503)
    const page = path.startsWith('/page/') ? site?.pages.find((p) => p.id === path.slice(6)) : undefined
    if (path.startsWith('/page/')) ensure(page, 'Страница не найдена', 404)
    const publicPage = c && site && (!path || page)
    const title = page?.title || site?.title || site?.name || 'Forma · мебель в 3D'
    const meta = publicPage
      ? '<link rel="canonical" href="' +
        escapeHtml(siteOrigin(db, c) + path) +
        '"><meta name="description" content="' +
        escapeHtml(site.description) +
        '"><meta property="og:title" content="' +
        escapeHtml(title) +
        '">' +
        (site.cover
          ? '<meta property="og:image" content="' +
            escapeHtml(
              siteOrigin(db, c).split('/s/')[0] +
                '/api/store/' +
                c.slug +
                '/media/' +
                site.cover +
                '/web',
            ) +
            '">'
          : '')
      : ''
    if (publicPage) res.header('X-Robots-Tag', 'index, follow')
    if (embed && site) res.header('Content-Security-Policy', csp(["'self'", ...site.embeds].join(' ')))
    return res.type('text/html; charset=utf-8').send(
      readFileSync(file, 'utf8')
        .replace('<title>Forma</title>', () => '<title>' + escapeHtml(title) + '</title>' + meta)
        .replace('<html lang="ru"', '<html lang="ru" data-shop="' + (c?.slug || '') + '"'),
    )
  }
  function show(c: Company, res: FastifyReply, path: string) {
    ensure(access(db, c).visible, 'Сайт не найден', 404)
    ensure(
      ['', '/edit', '/embed', '/privacy', '/form'].includes(path) ||
        /^\/page\/[A-Za-z0-9_-]+$/.test(path),
      'Раздел не найден',
      404,
    )
    const site = release(db, c).site
    if (site.publishPage === false) {
      if (!path) return res.redirect(siteOrigin(db, c) + '/edit')
      ensure(!path.startsWith('/page/'), 'Раздел не найден', 404)
    }
    return html(res, c, site, path, path === '/embed')
  }
  app.get('/', async (req, res) =>
    req.storefront ? show(db.company(req.storefront), res, '') : res.sendFile('index.html'),
  )
  for (const path of ['/edit', '/embed', '/privacy', '/page/:id', '/form']) {
    app.get(path, async (req, res) => {
      ensure(req.storefront, 'Витрина не найдена', 404)
      return show(db.company(req.storefront), res, req.url.split('?')[0])
    })
  }
  app.get('/configurator', async (req, res) =>
    res.redirect('/configurator/' + (req.url.includes('?') ? '?' + req.url.split('?')[1] : '')),
  )
  app.get('/configurator/', async (req, res) => res.sendFile('configurator/index.html'))
  for (const path of [
    '/business',
    '/data',
    '/app',
    '/control',
    '/project',
    '/preview',
    '/editor',
    '/payment',
    '/payment/local',
  ]) {
    app.get(path, async (req, res) => html(res))
  }
  for (const path of ['/s/:slug', '/s/:slug/*']) {
    app.get(path, async (req, res) => {
      const c = storefront(db, req)
      const part = req.url
        .split('?')[0]
        .slice(3 + c.slug.length)
        .replace(/\/$/, '')
      return show(c, res, part)
    })
  }
  app.get('/robots.txt', async (req, res) => {
    const site = req.storefront
      ? '\nSitemap: ' + siteOrigin(db, db.company(req.storefront)) + '/sitemap.xml'
      : ''
    return res
      .type('text/plain')
      .send(
        'User-agent: *\nDisallow: /api/\nDisallow: /control\nDisallow: /app\nDisallow: /project\nDisallow: /preview\nDisallow: /edit' +
          site,
      )
  })
  app.get('/sitemap.xml', async (req, res) => {
    const urls: string[] = []
    if (req.storefront) {
      const c = db.company(req.storefront)
      ensure(access(db, c).visible, 'Витрина не опубликована', 404)
      const base = siteOrigin(db, c)
      const site = release(db, c).site
      if (site.publishPage !== false)
        urls.push(base + '/', ...site.pages.map((p) => base + '/page/' + p.id))
    } else {
      urls.push(db.cfg.url.origin + '/business')
      for (const row of db.all(
        'SELECT id FROM companies WHERE published IS NOT NULL AND blocked=0 AND deleted IS NULL',
      )) {
        const c = db.company(row.id)
        const base = siteOrigin(db, c)
        if (!base.startsWith(db.cfg.url.origin + '/s/')) continue
        const site = release(db, c).site
        if (site.publishPage !== false)
          urls.push(base + '/', ...site.pages.map((p) => base + '/page/' + p.id))
      }
    }
    return res
      .type('application/xml')
      .send(
        '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
          urls.map((u) => '<url><loc>' + escapeHtml(u) + '</loc></url>').join('') +
          '</urlset>',
      )
  })
}
const csp = (ancestors: string) =>
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob:; script-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors " +
  ancestors
function hostContext(db: DB, req: FastifyRequest) {
  const host = req.headers.host?.toLowerCase()
  ensure(host && /^[a-z0-9.-]+(:\d+)?$/.test(host), 'Недопустимый адрес', 400)
  const path = req.url.split('?')[0]
  ensure(
    !path.includes('\\') && !path.includes('%') && !path.includes('..') && !path.includes('//'),
    'Некорректный адрес',
  )
  if (host === db.cfg.url.host) return
  const domain = host.split(':')[0]
  const tenant = tenantForHost(db, domain)
  ensure(tenant, 'Неизвестный адрес', 404)
  const c = db.company(tenant)
  ensure(access(db, c).visible, 'Сайт недоступен', 404)
  req.storefront = req.accounted = c.id
  ensure(
    path.startsWith('/api/store/' + c.slug + '/') ||
      /^\/(?:assets|models|interiors|page)\//.test(path) ||
      [
        '/',
        '/robots.txt',
        '/sitemap.xml',
        '/edit',
        '/embed',
        '/form',
        '/privacy',
        '/floor.jpg',
        '/forest.hdr',
        '/mark.svg',
        '/mark-light.svg',
        '/favicon.ico',
        '/widget.js',
      ].includes(path),
    'Недоступно на этой витрине',
    404,
  )
}
export async function server(db: DB, root = resolve('dist')) {
  const app = Fastify({
    logger: false,
    trustProxy: db.cfg.trustProxy,
    bodyLimit: 2_000_000,
    requestTimeout: 30000,
  })
  app.decorateRequest('storefront', null)
  app.decorateRequest('accounted', null)
  app.decorateRequest('payloadBytes', 0)
  await app.register(cookie)
  app.addHook('onRequest', async (req, res) => {
    res
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer')
      .header('Cache-Control', 'private, no-store')
      .header('X-Robots-Tag', 'noindex, nofollow')
      .header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
      .header('Content-Security-Policy', csp("'self'"))
    if (!db.cfg.local) res.header('Strict-Transport-Security', 'max-age=31536000')
    hostContext(db, req)
    if (!['GET', 'HEAD'].includes(req.method) && req.url.split('?')[0] !== '/api/payments/notify') {
      const origin = req.headers.origin
      ensure(
        req.headers['x-forma'] === '1' &&
          (!origin || origin === db.cfg.url.protocol + '//' + req.headers.host),
        'Неподтверждённый источник запроса',
        403,
      )
    }
    if (req.url.startsWith('/api/')) db.limit('http:' + req.ip, 1200, minute)
  })
  app.addHook('onSend', async (req, _res, payload) => {
    if (req.accounted)
      req.payloadBytes =
        typeof payload === 'string'
          ? Buffer.byteLength(payload)
          : Buffer.isBuffer(payload)
            ? payload.length
            : 0
    return payload
  })
  app.addHook('onResponse', async (req, res) => {
    const path = req.routeOptions.url
    // The tenant can only be set by a verified host, membership, published page or narrow link.
    const company =
      req.accounted && db.one('SELECT 1 FROM companies WHERE id=? AND deleted IS NULL', req.accounted)
        ? req.accounted
        : ''
    if (path?.startsWith('/api/'))
      db.metric(company, path, Math.ceil(res.elapsedTime), res.statusCode >= 400)
    if (company && req.method !== 'HEAD' && res.statusCode !== 304) {
      const size = req.payloadBytes || Number(res.getHeader('content-length'))
      if (Number.isSafeInteger(size) && size > 0) db.metric(company, 'traffic.bytes', size)
    }
  })
  app.setErrorHandler((e: Error & { statusCode?: number }, req, res) => {
    if (e instanceof z.ZodError) {
      const issue = e.issues[0]
      return res.status(422).send({
        error: /[а-яё]/i.test(issue.message)
          ? issue.message
          : 'Проверьте поле «' + issue.path.join('.') + '»',
        field: issue.path,
      })
    }
    if (e instanceof Failure) return res.status(e.status).send({ error: e.message, details: e.details })
    if (e instanceof ProductError) return res.status(422).send({ error: e.message })
    if (e.statusCode && e.statusCode < 500)
      return res.status(e.statusCode).send({ error: 'Проверьте формат и размер запроса' })
    console.error(
      'Ошибка сервера',
      req.routeOptions.url,
      e.name,
      e.stack
        ?.split('\n')
        .filter((l) => l.trim().startsWith('at '))
        .slice(0, 3),
    )
    return res.status(500).send({ error: 'Операция не завершена. Повторите с теми же данными.' })
  })
  if (existsSync(root)) {
    await app.register(files, { root, serve: false, index: false })
    app.get('/*', async (req, res) => {
      const file = req.url.split('?')[0].slice(1)
      if (file === 'favicon.ico') return res.code(204).send()
      ensure(
        /^(?:(?:assets|models|interiors|share|help)\/[a-zA-Z0-9_.\/-]+|widget\.js|forma-table\.glb|artist\.txt|floor.jpg|forest.hdr|mark(?:-light)?.svg)$/.test(
          file,
        ) && !file.endsWith('.html'),
        'Не найдено',
        404,
      )
      if (file.startsWith('assets/')) res.header('Cache-Control', 'public, max-age=31536000, immutable')
      return res.sendFile(file)
    })
    appRoutes(app, db, root)
  }
  app.get('/api/health', async () => ({ ok: db.value('SELECT 1') === 1 }))
  identityRoutes(app, db)
  teamRoutes(app, db)
  siteRoutes(app, db)
  continuations(app, db)
  intakeRoutes(app, db)
  leadRoutes(app, db)
  reports(app, db)
  controlRoutes(app, db)
  billingRoutes(app, db)
  domainRoutes(app, db)
  mediaRoutes(app, db)
  serviceRoutes(app, db)
  privacyRoutes(app, db)
  app.get('/api/store/:slug/site', async (req) => {
    const c = storefront(db, req)
    return publicSite(db, c, release(db, c))
  })
  app.post('/api/store/:slug/quote', async (req) => {
    const c = storefront(db, req)
    const { project } = z.object({ project: z.unknown() }).parse(req.body)
    const { quote, signature } = estimate(db, c, project)
    return { quote, signature }
  })
  app.post('/api/preview', async (req) => {
    const { key, project } = z
      .object({ key: z.string().length(43), project: z.unknown().optional() })
      .parse(req.body)
    const { c, row } = resolveLink(db, key, 'preview')
    req.accounted = c.id
    const s = decode<Snapshot>(row.target)
    if (project) return { quote: estimate(db, c, project, s, 0).quote }
    return { ...publicSite(db, c, s, true, 0), grant: mediaGrant(db, row.id) }
  })
  return app
}
