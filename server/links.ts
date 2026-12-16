import { request } from 'node:https'
import { isIP } from 'node:net'
import { safeAddress } from './jobs'
import { DB, Failure } from './db'
import { minute } from './config'
import { allBlocks, type Draft } from '../src/platform/schema'
import type { Issue } from './sites'

// Never follow a redirect with the first connection's authorization, DNS result or request headers.
export async function inspectLink(raw: string, signal: AbortSignal) {
  let uri = new URL(raw)
  for (let i = 0; i < 4; i++) {
    uri.hash = ''
    const target = await safeAddress(uri.href)
    signal.throwIfAborted()
    const result = await new Promise<{ status: number; location?: string }>((resolve, reject) => {
      const req = request(
        target.url,
        {
          method: 'HEAD',
          signal,
          agent: false,
          family: target.ip.family,
          lookup: (_hostname, _options, cb) => cb(null, target.ip.address, target.ip.family),
        },
        (res) => {
          resolve({ status: res.statusCode ?? 0, location: res.headers.location })
          res.destroy()
        },
      )
      req.once('error', reject)
      req.end()
    })
    if ([301, 302, 303, 307, 308].includes(result.status) && result.location) {
      uri = new URL(result.location, uri)
      continue
    }
    if ([404, 410].includes(result.status)) return 'broken'
    return result.status >= 200 && result.status < 300 ? 'ok' : 'unknown'
  }
  return 'unknown'
}
export function obviousBadUrl(u: URL) {
  return (
    u.protocol !== 'https:' ||
    !!u.port ||
    !!u.username ||
    !!u.password ||
    !u.hostname.includes('.') ||
    !!isIP(u.hostname) ||
    /\.(?:localhost|local|internal|invalid)$/i.test(u.hostname)
  )
}
export async function verifyLinks(db: DB, company: string, draft: Draft, probe = inspectLink) {
  const blocks = allBlocks(draft)
  const list = Array.from(new Set(blocks.filter((b) => !b.hidden && b.link).map((b) => b.link)))
  const errors: Issue[] = [],
    warnings: Issue[] = []
  if (list.length === 0) return { errors, warnings }
  if (db.cfg.local && probe === inspectLink) {
    warnings.push({
      tab: 'site',
      message:
        'Локально проверен формат ссылок. Доступность внешних страниц проверяется на HTTPS-стенде.',
    })
    return { errors, warnings }
  }
  db.limit('links:' + company, 8, minute)
  const signal = AbortSignal.timeout(7500)
  async function check() {
    for (let url = list.pop(); url; url = list.pop()) {
      const name = blocks.find((b) => b.link === url)?.title || new URL(url).hostname
      const tab = draft.blocks.some((b) => b.link === url) ? 'site' : 'domains'
      const result = signal.aborted
        ? 'unknown'
        : await probe(url, signal).catch((e) => (e instanceof Failure ? 'broken' : 'unknown'))
      if (result === 'broken')
        errors.push({ tab, message: name + ' · ссылка недоступна, проверьте адрес кнопки.' })
      if (result === 'unknown')
        warnings.push({
          tab,
          message: name + ' · сайт не подтвердил доступность ссылки. Откройте её вручную.',
        })
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, list.length) }, check))
  return { errors, warnings }
}
