import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { DB, ensure, json, decode, type Company, type Session } from './db'
import { operator, mask, idSchema } from './identity'
import { access, stopRenewal } from './access'
import { operations } from './operations'
import { uid, day, minute, policySchema } from './config'
import { sessions } from './accounts'
import { notify } from './jobs'
import type { Draft } from '../src/platform/schema'

const base = '/api/control'
const reasonSchema = z.string().trim().min(3).max(500)
export function companies(db: DB) {
  const rows = db.all<
    Company & {
      owner: string
      email_ok: number
      phone_key: string | null
      visits: number
      count: number
      bytes: number
      first: number | null
    }
  >(`
    SELECT c.*,u.email AS owner,u.email_ok,u.phone_key,
    (SELECT count(*) FROM leads WHERE company=c.id) AS count,
    (SELECT min(created) FROM leads WHERE company=c.id) AS first,
    (SELECT count(*) FROM events WHERE company=c.id AND kind='visit') AS visits,
    (SELECT coalesce(sum(bytes),0) FROM assets WHERE company=c.id) AS bytes
    FROM companies c JOIN members m ON m.company=c.id AND m.role='owner' JOIN users u ON u.id=m.user_id WHERE c.deleted IS NULL ORDER BY c.created DESC`)
  return rows.map((c) => {
    const a = access(db, c)
    const p = db.terms(c.policy)
    const billing = c.billing
      ? db.open<{ inn: string; name: string }>(c.billing, 'billing:' + c.id)
      : null
    const currentPayment =
      db.value(
        "SELECT p.amount FROM payments p WHERE p.company=? AND p.state='succeeded' AND p.order_id IS NULL AND p.revoked_at IS NULL AND p.period_start<=? AND p.period_end>? AND p.amount>(SELECT coalesce(sum(amount),0) FROM refunds WHERE payment=p.id AND state='succeeded') ORDER BY period_start DESC LIMIT 1",
        c.id,
        db.now,
        db.now,
      ) || 0
    return {
      currentPayment,
      id: c.id,
      name: c.name,
      slug: c.slug,
      owner: c.owner,
      converted: !!db.value(
        "SELECT count(*) FROM payments WHERE company=? AND state='succeeded' AND order_id IS NULL",
        c.id,
      ),
      contacts: !!c.email_ok && !!c.phone_key,
      created: c.created,
      updated: c.updated,
      policy: c.policy,
      proposed: c.proposed_policy,
      accepted: c.accepted,
      mode: a.mode,
      remaining: a.remaining,
      capacity: a.capacity,
      paidUntil: c.paid_until,
      paidOnce: !!c.paid_once,
      graceUntil: c.grace_until,
      paused: !!c.paused,
      auto: !!c.auto,
      blocked: !!c.blocked,
      published: c.published,
      review: c.review,
      theme: c.theme,
      discount: c.discount,
      bytes: c.bytes,
      visits: c.visits,
      leads: c.count,
      first: c.first,
      price: p.price ? Math.round((p.price * (100 - c.discount)) / 100) : null,
      billing,
      domains: db.all('SELECT host FROM domains WHERE company=?', c.id).map((r) => r.host),
    }
  })
}
type Note = {
  id: string
  company: string
  body: string
  due: number | null
  done: number | null
  created: number
}
function readNotes(db: DB, company?: string) {
  const notes = company
    ? db.all<Note>('SELECT * FROM private_notes WHERE company=? ORDER BY created DESC', company)
    : db.all<Note>(
        'SELECT n.* FROM private_notes n JOIN companies c ON c.id=n.company WHERE c.deleted IS NULL AND n.done IS NULL AND n.due IS NOT NULL AND n.due<=? ORDER BY n.due',
        db.now + day,
      )
  return notes.map((n) => ({ ...n, body: db.open(n.body, 'note:' + n.id) }))
}
export function summary(db: DB) {
  const list = companies(db)
  const paid = list.filter((c) => c.mode === 'paid' && c.currentPayment > 0)
  const customers = list.filter((c) => c.converted)
  const cash =
    db.value("SELECT coalesce(sum(amount),0) FROM payments WHERE state='succeeded'") -
    db.value("SELECT coalesce(sum(amount),0) FROM refunds WHERE state='succeeded'") +
    db.value("SELECT coalesce(sum(quantity),0) FROM data_totals WHERE kind='cash' AND company=''")
  return {
    list,
    cash,
    mrr: paid.reduce((sum, c) => sum + c.currentPayment, 0),
    converted: customers.length,
    now: db.now,
    open: db.value('SELECT count(*) FROM disputes WHERE resolved IS NULL'),
    pending: db.value(
      "SELECT (SELECT count(*) FROM jobs WHERE state='failed')+(SELECT count(*) FROM assets WHERE state='failed')",
    ),
    due: readNotes(db),
    notices: db.all('SELECT * FROM notices WHERE company IS NULL ORDER BY created DESC LIMIT 50'),
  }
}

export function controlRoutes(app: FastifyInstance, db: DB) {
  app.get(base, async (req) => {
    const s = operator(db, req)
    return {
      ...summary(db),
      sessions: sessions(db, s),
      verifiedUntil: s.verified + 5 * minute,
      policies: db
        .all<{ id: number; created: number; reason: string }>(
          'SELECT id,created,reason FROM policies ORDER BY id DESC',
        )
        .map((row) => ({ ...row, policy: db.terms(row.id) })),
    }
  })
  app.post(base + '/policy', async (req) => {
    operator(db, req, true)
    const { policy, reason, confirm } = z
      .object({ policy: policySchema, reason: reasonSchema, confirm: z.literal(true) })
      .parse(req.body)
    ensure(policy.price, 'Задайте цену в рублях')
    ensure(
      policy.consent && policy.privacy && policy.terms !== 'Ожидается настройка условий владельцем.',
      'Добавьте действующие условия, политику и отдельный текст согласия на обработку данных.',
    )
    return db.tx(() => {
      const previous = db.terms()
      const id = Number(
        db.run(
          'INSERT INTO policies(created,settings,reason) VALUES(?,?,?)',
          db.now,
          json(policy),
          reason,
        ).lastInsertRowid,
      )
      db.audit(null, 'operator', 'policy.create', String(id), reason, {
        previous: previous.id,
        price: policy.price,
      })
      return { id }
    })
  })
  app.get(base + '/company/:id', async (req) => {
    const session = operator(db, req)
    const { id } = z.object({ id: idSchema }).parse(req.params)
    const c = db.company(id),
      draft = decode<Draft>(c.draft)
    const owner = db.user(
      db.value<string>("SELECT user_id FROM members WHERE company=? AND role='owner'", id),
    )
    const permission = db.one<{ scope: string; purpose: string; expires: number }>(
      'SELECT scope,purpose,expires FROM support WHERE company=? AND session=? AND expires>? ORDER BY expires DESC LIMIT 1',
      id,
      session.id,
      db.now,
    )
    const support = permission?.scope === 'contacts'
    if (permission)
      db.audit(id, 'operator', 'support.view', id, permission.purpose, { scope: permission.scope })
    return {
      now: db.now,
      usage: {
        sms: db.usage('sms:' + id).count,
        models: db.usage('glb-upload:' + id).count,
        traffic: db.value(
          "SELECT coalesce(sum(total),0) FROM metrics WHERE name='traffic.bytes' AND company=? AND hour>=?",
          id,
          Math.floor(db.now / 3600000) * 3600000 - 23 * 3600000,
        ),
      },
      contact: {
        phone: draft.phone,
        email: draft.email,
        verifiedPhone: owner.phone ? db.open(owner.phone, 'user:' + owner.id) : null,
      },
      policy: db.terms(c.policy),
      zones: draft.zones,
      timezone: draft.timezone,
      products: draft.products.map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        status: p.status,
        asset: p.asset,
      })),
      team: db.all(
        'SELECT u.email,m.role,m.joined FROM members m JOIN users u ON u.id=m.user_id WHERE m.company=?',
        id,
      ),
      releases: db.all('SELECT id,created,source FROM releases WHERE company=? ORDER BY id DESC', id),
      access: access(db, c),
      domains: db.all('SELECT host,verified,tls,error FROM domains WHERE company=?', id),
      leads: db
        .all(
          'SELECT id,contact,created,trial,stage FROM leads WHERE company=? AND deleted IS NULL ORDER BY created DESC',
          id,
        )
        .map((l) => {
          const phone = db.open<{ phone: string }>(l.contact, 'lead:' + l.id).phone
          return { ...l, contact: support ? phone : mask(phone) }
        }),
      permission,
      quota: db.all('SELECT lead,delta,reason,created FROM quota WHERE company=?', id),
      audit: db.all('SELECT * FROM audit WHERE company=? ORDER BY id DESC LIMIT 200', id),
      agreements: db.all(
        "SELECT * FROM consents WHERE company=? AND purpose IN ('terms','auto','billing') ORDER BY id DESC",
        id,
      ),
      notes: readNotes(db, id),
      latest: db.value(
        'SELECT max(time) FROM (SELECT max(last_seen) AS time FROM sessions s JOIN members m ON s.user_id=m.user_id WHERE m.company=? UNION SELECT max(created) FROM events WHERE company=?)',
        id,
        id,
      ),
      appeals: db.all(
        "SELECT id,brief,created FROM orders WHERE company=? AND type='appeal' ORDER BY created DESC",
        id,
      ),
      billing: c.billing ? db.open(c.billing, 'billing:' + id) : null,
      operations: db.all(
        'SELECT id,amount,state,created,confirmed,type FROM payments WHERE company=? ORDER BY created DESC',
        id,
      ),
    }
  })
  app.post(base + '/note', async (req) => {
    operator(db, req)
    const d = z
      .object({
        company: idSchema,
        body: z.string().trim().min(1).max(3000),
        due: z.int().nullable(),
        done: idSchema.optional(),
      })
      .parse(req.body)
    db.company(d.company)
    if (d.done)
      db.run('UPDATE private_notes SET done=? WHERE company=? AND id=?', db.now, d.company, d.done)
    else {
      const id = uid()
      db.run(
        'INSERT INTO private_notes VALUES(?,?,?,?,?,NULL)',
        id,
        d.company,
        db.now,
        db.seal(d.body, 'note:' + id),
        d.due,
      )
    }
    return { ok: true }
  })
  app.post(base + '/support', async (req) => {
    const s = operator(db, req, true)
    const d = z
      .object({
        company: idSchema,
        scope: z.enum(['view', 'contacts']),
        purpose: reasonSchema,
        basis: reasonSchema,
        reason: reasonSchema,
        confirm: z.literal(true),
        minutes: z.int().min(1).max(30),
      })
      .parse(req.body)
    const c = db.company(d.company)
    db.tx(() => {
      db.run('DELETE FROM support WHERE session=?', s.id)
      db.run(
        'INSERT INTO support VALUES(?,?,?,?,?,?,?)',
        uid(),
        c.id,
        s.id,
        d.purpose,
        d.basis,
        d.scope,
        db.now + d.minutes * minute,
      )
      db.audit(c.id, 'operator', 'support.start', c.id, d.purpose, {
        reason: d.reason,
        basis: d.basis,
        scope: d.scope,
        minutes: d.minutes,
      })
      db.notice(
        c.id,
        'Открыт доступ поддержки',
        d.purpose + ' · только чтение в течение ' + d.minutes + ' мин.',
        'team',
        true,
      )
    })
    return { ok: true }
  })
  app.post(base + '/support/end', async (req) => {
    const s = operator(db, req)
    const { company } = z.object({ company: idSchema }).parse(req.body)
    db.run('DELETE FROM support WHERE session=? AND company=?', s.id, company)
    db.audit(company, 'operator', 'support.end', company, 'Завершено вручную')
    return { ok: true }
  })
  app.get(base + '/evidence', async (req) => {
    operator(db, req)
    return db.all(`SELECT l.id,l.company,l.created,l.verified,l.source,l.trial,l.policy,l.zone_version,c.review,
      (SELECT count(*) FROM projects WHERE company=l.company AND lead=l.id AND author='customer') AS versions,
      (SELECT count(*) FROM leads x WHERE x.company=l.company AND x.contact_key=l.contact_key) AS contacts,
      (SELECT coalesce(sum(delta),0) FROM quota WHERE company=l.company AND lead=l.id) AS used,
      (SELECT decision FROM disputes WHERE company=l.company AND lead=l.id) AS decision
      FROM leads l JOIN companies c ON c.id=l.company WHERE c.deleted IS NULL ORDER BY l.created DESC`)
  })
  app.post(base + '/manage', async (req) => {
    operator(db, req, true)
    const { company, action, reason, value } = z
      .object({
        company: idSchema,
        reason: reasonSchema,
        action: z.enum([
          'pause',
          'resume',
          'block',
          'unblock',
          'unpublish',
          'stop-auto',
          'approve',
          'deny',
          'bonus',
          'extend',
          'discount',
          'policy',
          'atelier',
          'forma',
        ]),
        value: z.int().min(0).max(1000000).default(0),
        confirm: z.literal(true),
      })
      .parse(req.body)
    return db.tx(() => {
      const c = db.company(company)
      const before = access(db, c)
      switch (action) {
        case 'block':
        case 'unblock':
          db.run('UPDATE companies SET blocked=? WHERE id=?', +(action === 'block'), c.id)
          if (action === 'block') stopRenewal(db, c, 'operator', reason)
          break
        case 'pause':
        case 'resume':
          db.run('UPDATE companies SET paused=? WHERE id=?', +(action === 'pause'), c.id)
          break
        case 'unpublish':
          db.run('UPDATE companies SET published=NULL WHERE id=?', c.id)
          break
        case 'approve':
        case 'deny':
          db.run(
            'UPDATE companies SET review=? WHERE id=?',
            action === 'approve' ? 'ok' : 'denied',
            c.id,
          )
          db.run(
            "UPDATE orders SET status='done',feedback=?,updated=? WHERE company=? AND type='appeal' AND status='new'",
            reason,
            db.now,
            c.id,
          )
          break
        case 'stop-auto':
          stopRenewal(db, c, 'operator', reason)
          break
        case 'bonus':
          ensure(value > 0 && value <= 100 && !c.paid_once, 'Укажите от 1 до 100 мест для теста')
          db.run('UPDATE companies SET bonus=bonus+? WHERE id=?', value, c.id)
          break
        case 'extend':
          ensure(value > 0 && value <= 366, 'Укажите от 1 до 366 дней')
          db.run(
            'UPDATE companies SET paid_once=1,paid_until=max(paid_until,?)+?,grace_until=0,anchor=NULL WHERE id=?',
            db.now,
            value * day,
            c.id,
          )
          break
        case 'discount':
          ensure(value <= 90, 'Максимальная скидка 90%')
          db.run('UPDATE companies SET discount=? WHERE id=?', value, c.id)
          if (c.auto) stopRenewal(db, c, 'operator', 'Нужно согласовать цену')
          break
        case 'policy':
          ensure(db.terms(value).price, 'У этого тарифа не опубликована цена.')
          db.run(
            'UPDATE companies SET proposed_policy=? WHERE id=?',
            value === c.policy ? null : value,
            c.id,
          )
          break
        case 'atelier':
        case 'forma':
          db.run('UPDATE companies SET theme=?,updated=? WHERE id=?', action, db.now, c.id)
          break
      }
      const updated = db.company(c.id)
      const after = access(db, updated)
      db.audit(c.id, 'operator', 'access.' + action, c.id, reason, {
        value,
        before,
        after,
        oldPolicy: c.policy,
        newPolicy: updated.policy,
        oldEnd: c.paid_until,
        newEnd: updated.paid_until,
      })
      if (action === 'policy')
        notify(
          db,
          c.id,
          updated.proposed_policy ? 'Предложен новый тариф' : 'Предложение отозвано',
          reason + ' · До принятия остаются прежние условия.',
          'billing',
          true,
        )
      else notify(db, c.id, 'Условия доступа обновлены', reason + ' · ' + after.label, 'billing', true)
      return after
    })
  })
  app.get(base + '/disputes', async (req) => {
    operator(db, req)
    return db
      .all(
        `SELECT d.*,c.name,l.policy,l.zone_version,l.verified,l.created AS submitted,
      (SELECT id FROM projects WHERE lead=l.id ORDER BY created LIMIT 1) AS project,
      (SELECT reason FROM quota WHERE lead=l.id AND delta=1) AS evidence,
      (SELECT count(*) FROM projects WHERE lead=l.id) AS versions
      FROM disputes d JOIN companies c ON c.id=d.company JOIN leads l ON l.company=d.company AND d.lead=l.id ORDER BY d.created DESC`,
      )
      .map((row) => ({
        ...row,
        comment: db
          .open(row.comment, 'dispute:' + row.id)
          .replace(/(?:\+?\d[\s\-()]*){7,}/g, '[скрыто]')
          .replace(/\S+@\S+/g, '[скрыто]'),
      }))
  })
  operations(app, db)
}
