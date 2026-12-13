import type { IncomingMessage, ServerResponse } from 'node:http'
import { unzipSync } from 'fflate'
import { archiveName, pack, unpack, type Snapshots } from '../src/core/archive'
import { validContact } from '../src/core/contactInput'
import { total } from '../src/core/price'
import { rub } from '../src/core/model'

const max = 20_000_000
const names = ['3d.png', '3d-reverse.png', 'plan.png'] as const
function pictures(data: Buffer) {
  const files = unzipSync(data, {
    filter: (f) =>
      names.some((n) => f.name === n) &&
      f.compression === 0 &&
      f.size === f.originalSize &&
      f.size <= 7_000_000,
  })
  const views = {} as Snapshots
  for (const name of names) {
    const image = Buffer.from(files[name])
    if (
      image.subarray(0, 16).toString('hex') !== '89504e470d0a1a0a0000000d49484452' ||
      image.readUInt32BE(16) !== 1440 ||
      image.readUInt32BE(20) !== 1080 ||
      image.subarray(-12).toString('hex') !== '0000000049454e44ae426082'
    )
      throw Error('PNG')
    views[name] = image
  }
  return views
}
export function manager(env: Record<string, string | undefined>, request = fetch) {
  const token = env.TELEGRAM_BOT_TOKEN?.trim(),
    chat = env.TELEGRAM_CHAT_ID?.trim()
  const enabled = Boolean(token && /^\d+:[\w-]+$/.test(token) && chat && /^-?\d+$/.test(chat))
  const counts = new Map<string, number>()
  let reset = 0,
    inFlight = 0
  return async (req: IncomingMessage, res: ServerResponse) => {
    const reply = (status: number, body: object = { ok: false }) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    if (req.method === 'GET') return reply(200, { enabled })
    if (req.method !== 'POST') return reply(405)
    if (!enabled) return reply(503)
    if (
      req.headers['content-type'] !== 'application/zip' ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
    )
      return reply(403)
    const contact = String(req.headers['x-project-contact'] || '').trim()
    if (!validContact(contact)) return reply(400)
    const size = Number(req.headers['content-length'])
    if (!Number.isInteger(size) || size <= 0 || size > max) return reply(413)
    if (Date.now() > reset) {
      counts.clear()
      reset = Date.now() + 60000
    }
    const key = req.socket.remoteAddress || 'unknown'
    const used = counts.get(key) || 0
    if (used >= 5 || inFlight >= 3) return reply(429)
    counts.set(key, used + 1)
    inFlight++
    let sending = false
    try {
      const chunks: Buffer[] = []
      let n = 0
      for await (const chunk of req) {
        n += chunk.length
        if (n > max) return reply(413)
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      const p = unpack(bytes)
      p.name = p.name.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ').trim()
      if (!p.name) return reply(400)
      // Generate the specification and archive from validated data. Discard extra files.
      const zip = pack(p, pictures(bytes))
      const form = new FormData()
      form.set('chat_id', chat!)
      form.set(
        'caption',
        [
          'Новый проект мебели',
          'Для ответа · ' + contact,
          p.name,
          'Предметов · ' + p.items.length,
          'Предварительно · ' + rub(total(p)),
        ].join('\n'),
      )
      form.set('document', zip, archiveName(p))
      sending = true
      const response = await request('https://api.telegram.org/bot' + token + '/sendDocument', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(30000),
        redirect: 'error',
      })
      const result = await response.json()
      if (!response.ok || result?.ok !== true || !result.result?.message_id) return reply(502)
      reply(200, { ok: true })
    } catch {
      reply(sending ? 502 : 400)
    } finally {
      inFlight--
    }
  }
}
