import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { DB, ensure } from './db'
import { uid, day, hour, token } from './config'
import { storefront } from './http'
import { estimate } from './pricing'
import { generate } from '../src/core/parts'
import { family, isRack } from '../src/core/catalog'
import { projectFinishes } from '../src/platform/products'
import type { Project } from '../src/core/model'
import type { Quote } from '../src/platform/schema'
type Transfer = { project: Project; quote: Quote; permission: 'view' | 'copy'; revoke: string }
// Do not retain local draft names or arbitrary identifiers from imported files.
function anonymous(p: Project) {
  const room = p.room,
    ids = new Map(room.vertices.map((v) => [v.id, uid()]))
  for (const v of room.vertices) v.id = ids.get(v.id)!
  for (const door of room.openings) {
    door.id = uid()
    door.wall = ids.get(door.wall)!
  }
  for (const o of room.obstacles) o.id = uid()
  for (const o of p.items) o.id = uid()
  room.id = uid()
  return p
}
export function continuations(app: FastifyInstance, db: DB) {
  const base = '/api/store/:slug/continue'
  app.post(base, async (req) => {
    const c = storefront(db, req)
    const { project, permission } = z
      .object({ project: z.unknown(), permission: z.enum(['view', 'copy']) })
      .parse(req.body)
    db.limit('transfer:' + c.id + ':' + req.ip, 12, hour)
    db.limit('transfer:' + c.id, 200, day)
    const valid = estimate(db, c, project)
    const checked = estimate(db, c, anonymous(valid.project))
    const raw = token(),
      revoke = token(),
      expires = db.now + 3 * day
    const blob = db.seal(
      { permission, project: checked.project, quote: checked.quote, revoke: db.hash('revoke', revoke) },
      'resume:' + c.id,
    )
    ensure(blob.length <= 256000, 'Слишком большой проект. Скачайте JSON.')
    db.run(
      "INSERT INTO links VALUES(?,?,?,'resume',?,?,?,NULL)",
      uid(),
      c.id,
      db.hash('resume', raw),
      blob,
      db.now,
      expires,
    )
    return { key: raw, revoke, expires }
  })
  app.post(base + '/open', async (req) => {
    const c = storefront(db, req)
    const { key, revoke, copy } = z
      .object({
        key: z.string().length(43),
        revoke: z.string().length(43).optional(),
        copy: z.boolean().default(false),
      })
      .parse(req.body)
    const row = db.one(
      "SELECT id,target,expires FROM links WHERE company=? AND kind='resume' AND token=? AND expires>? AND revoked IS NULL",
      c.id,
      db.hash('resume', key),
      db.now,
    )
    ensure(row, 'Срок ссылки истёк или доступ отозван', 410)
    const saved = db.open<Transfer>(row.target, 'resume:' + c.id)
    if (revoke) {
      ensure(db.hash('revoke', revoke) === saved.revoke, 'Недоступно', 403)
      db.run('DELETE FROM links WHERE id=?', row.id)
      return { ok: true }
    }
    if (copy) ensure(saved.permission === 'copy', 'Ссылка только для просмотра', 403)
    const current = estimate(db, c, saved.project)
    return {
      // A viewing link conveys a summary, never an importable copy or the room geometry.
      project: copy ? current.project : undefined,
      summary: current.project.items.map((item) => {
        const parts = item.asset ? [] : generate(item)
        return {
          id: item.id,
          w: item.w,
          h: item.h,
          d: item.d,
          sections:
            !item.asset && (family(item) === 'wardrobe' || isRack(item)) ? item.sections.length : 0,
          finishes: [...projectFinishes(item)],
          drawers: parts.filter((p) => p.role === 'drawer').length,
          shelves: parts.filter((p) => p.role === 'shelf').length,
        }
      }),
      quote: current.quote,
      previous: saved.quote,
      expires: row.expires,
      permission: saved.permission,
    }
  })
}
