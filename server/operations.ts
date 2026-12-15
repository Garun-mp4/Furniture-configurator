import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { DB, ensure } from './db'
import { operator, idSchema } from './identity'
import { day, hour } from './config'
import { smsCeiling } from './budget'
import { assetAction } from './assets'
import { access } from './access'

const base = '/api/control'
const sensitive = z.object({ reason: z.string().trim().min(3).max(500), confirm: z.literal(true) })
const retryInput = sensitive.extend({ id: idSchema })

export function operations(app: FastifyInstance, db: DB) {
  app.get(base + '/ops', async (req) => {
    operator(db, req)
    const start = Math.floor(db.now / hour) * hour - 23 * hour
    const global = db.usage('sms:all')
    const resources = db.all<{
      company: string
      policy: number
      files: number
      bytes: number
      traffic: number
    }>(
      `
      SELECT c.id AS company,c.policy,count(a.id) AS files,coalesce(sum(a.bytes),0) AS bytes,
      (SELECT coalesce(sum(total),0) FROM metrics WHERE name='traffic.bytes' AND company=c.id AND hour>=?) AS traffic
      FROM companies c LEFT JOIN assets a ON a.company=c.id WHERE c.deleted IS NULL GROUP BY c.id ORDER BY c.name`,
      start,
    )
    return {
      jobs: db.all(`SELECT id,type,company,created,state,due,done,last_error,attempts,
        (state='failed' AND payload<>'' AND challenge IS NULL AND type IN ('mail','webhook','telegram')) AS retry
        FROM jobs ORDER BY (state='failed') DESC, (state IN ('queued','running')) DESC,created DESC LIMIT 250`),
      media: db
        .all(
          `SELECT id,company,kind,state,queued,attempts,error,progress FROM assets
        WHERE state IN ('working','queued','failed') ORDER BY queued DESC LIMIT 250`,
        )
        .map((r) => ({ ...r, available: access(db, db.company(r.company)).upload })),
      domains: db.all(`SELECT r.host,r.company,d.tls,r.checked,r.error,d.verified FROM domain_requests r
        LEFT JOIN domains d ON r.host=d.host AND r.company=d.company ORDER BY r.created DESC`),
      metrics: db.all(
        `SELECT company,name,sum(count) AS count,sum(failures) AS failures,max(maximum) AS maximum,
        round(sum(total)*1.0/sum(count)) AS mean FROM metrics WHERE hour>=? AND name<>'traffic.bytes' GROUP BY company,name`,
        start,
      ),
      audit: db.all('SELECT * FROM audit ORDER BY id DESC LIMIT 250'),
      ceiling: db.cfg.smsCap,
      cap: smsCeiling(db),
      sms: global.count,
      expires: global.expires,
      health: db.value('SELECT 1') === 1 ? 'На связи' : 'Ошибка',
      backup: {
        automatic: db.cfg.automaticBackup,
        hours: db.cfg.backupHours,
        days: db.cfg.backupDays,
        last: db.one(
          'SELECT created,finished,status,bytes FROM backup_history ORDER BY created DESC LIMIT 1',
        ),
        ready: db.value("SELECT max(finished) FROM backup_history WHERE status='ready'"),
      },
      resources: resources.map((r) => {
        const terms = db.terms(r.policy)
        return {
          ...r,
          storage: terms.storageMb,
          models: db.usage('glb-upload:' + r.company).count,
          modelCap: terms.modelsPerDay,
          sms: db.usage('sms:' + r.company).count,
          cap: terms.smsPerDay,
        }
      }),
    }
  })
  app.post(base + '/sms-cap', async (req) => {
    operator(db, req, true)
    const { cap, reason } = sensitive.extend({ cap: z.int().min(0).max(db.cfg.smsCap) }).parse(req.body)
    return db.tx(() => {
      const previous = smsCeiling(db)
      db.run('INSERT OR REPLACE INTO safety(id,sms_cap,changed) VALUES(1,?,?)', cap, db.now)
      db.audit(null, 'operator', 'ops.sms-cap', 'safety', reason, { previous, cap })
      return { cap }
    })
  })
  app.post(base + '/retry', async (req) => {
    operator(db, req, true)
    const { id, reason } = retryInput.parse(req.body)
    return db.tx(() => {
      const job = db.one(
        "SELECT type,company FROM jobs WHERE id=? AND challenge IS NULL AND state='failed'",
        id,
      )
      ensure(
        job && ['mail', 'webhook', 'telegram'].includes(job.type),
        'Это задание нельзя повторить вручную',
      )
      db.limit('retry:' + id, 3, hour)
      ensure(
        db.run(
          "UPDATE jobs SET state='queued',due=?,attempts=0 WHERE id=? AND state='failed' AND payload<>''",
          db.now,
          id,
        ).changes,
        'Задание недоступно',
      )
      db.audit(job.company, 'operator', 'jobs.retry', id, reason)
      return { ok: true }
    })
  })
  app.post(base + '/retry-media', async (req) => {
    operator(db, req, true)
    const { id, reason } = retryInput.parse(req.body)
    return db.tx(() => {
      const job = db.one<{ company: string; production: string | null }>(
        'SELECT company,production FROM assets WHERE id=?',
        id,
      )
      ensure(job, 'Файл недоступен', 404)
      const result = assetAction(
        db,
        db.company(job.company),
        'operator',
        id,
        { action: 'retry' },
        job.production,
      )
      db.audit(job.company, 'operator', 'jobs.retry-media', id, reason)
      return result
    })
  })
}
