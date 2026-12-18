import { DB, ensure, type Company, type User } from './db'
import { stopRenewal } from './access'
import { uid } from './config'
import { history } from './accounting'
import { refreshJournal } from './archive'

// Only opaque identifiers go in the recovery journal. No phone numbers, reasons or file paths.
export function markRemoved(
  db: DB,
  kind:
    'lead' | 'company' | 'account' | 'consent' | 'correction' | 'profile' | 'link' | 'member' | 'auto',
  company: string,
  subject: string,
) {
  db.run(
    'INSERT INTO redactions(kind,company,subject,created) VALUES(?,?,?,?)',
    kind,
    company,
    subject,
    db.now,
  )
  db.afterCommit = refreshJournal
}
export function recordRequest(db: DB, company: string, subject: string, kind: string, actor: string) {
  const id = uid()
  db.run('INSERT INTO privacy VALUES(?,?,?,?,NULL,?,?)', id, company, kind, subject, db.now, db.now)
  db.audit(company || null, actor, 'privacy.' + kind, id, 'Исполнен запрос по данным', { subject })
  return id
}

export function forgetChallenge(db: DB, id: string) {
  db.run('DELETE FROM inbox WHERE id IN (SELECT id FROM jobs WHERE challenge=?)', id)
  db.run(
    "UPDATE jobs SET payload='',state='skipped',lease=NULL,done=coalesce(done,?) WHERE challenge=? AND state IN ('queued','running')",
    db.now,
    id,
  )
  db.run("UPDATE jobs SET payload='' WHERE challenge=?", id)
  db.run('DELETE FROM challenges WHERE id=?', id)
}

// Called inside one write transaction. Keep only the proof of quota consumption and financial/legal evidence.
export function forgetLead(db: DB, company: string, lead: string, actor: string, reason: string) {
  const row = db.one(
    'SELECT contact,contact_key,zone_version FROM leads WHERE id=? AND company=? AND deleted IS NULL',
    lead,
    company,
  )
  if (!row) return false
  if (row.contact) {
    const phone = db.open<{ phone: string }>(row.contact, 'lead:' + lead).phone
    for (const ch of db.all(
      'SELECT id FROM challenges WHERE tenant=? AND address_key=?',
      company,
      db.hash('phone', phone),
    ))
      forgetChallenge(db, ch.id)
  }
  db.run(
    "DELETE FROM links WHERE company=? AND kind IN ('project','offer') AND target IN (SELECT id FROM projects WHERE company=? AND lead=?)",
    company,
    company,
    lead,
  )
  db.run("DELETE FROM submissions WHERE company=? AND json_extract(result,'$.number')=?", company, lead)
  db.run('DELETE FROM projects WHERE company=? AND lead=?', company, lead)
  db.run('DELETE FROM activity WHERE company=? AND lead=?', company, lead)
  const dispute = db.one('SELECT id FROM disputes WHERE company=? AND lead=?', company, lead)
  if (dispute)
    db.run(
      'UPDATE disputes SET comment=? WHERE id=?',
      db.seal('Текст удалён по запросу или сроку хранения', 'dispute:' + dispute.id),
      dispute.id,
    )
  db.run(
    `UPDATE leads SET deleted=?,updated=?,manager=NULL,contact=NULL,contact_key=?,campaign='',city='',next_at=NULL,
    stage='deleted',refusal=NULL,detail='{}' WHERE id=? AND company=?`,
    db.now,
    db.now,
    db.hash('deleted:' + company, lead),
    lead,
    company,
  )
  db.consent(company, lead, 'calculation', row.zone_version, false, { reason })
  db.consent(company, lead, 'marketing', row.zone_version, false, { reason })
  db.audit(company, actor, 'lead.erase', lead, reason)
  markRemoved(db, 'lead', company, lead)
  return true
}

export function forgetCompany(db: DB, c: Company, actor: string) {
  const id = c.id
  stopRenewal(db, c, actor, 'Завершение обслуживания', true)
  // Never resend an uncertain charge. The provider may already have accepted the original request.
  for (const p of db.all(
    "SELECT id,external,attempts,type,provider FROM payments WHERE company=? AND state IN ('creating','pending','review')",
    id,
  )) {
    const unsent = !p.external && !Number(p.attempts) && p.provider !== 'bank'
    if (unsent)
      db.run("UPDATE payments SET state='canceled',updated=?,url=NULL,lease=0 WHERE id=?", db.now, p.id)
    else if (!p.external && p.provider !== 'bank')
      db.run(
        "UPDATE payments SET state='review',review='Нет номера операции при закрытии компании',url=NULL,updated=? WHERE id=?",
        db.now,
        p.id,
      )
    history(db, p.id, unsent ? 'canceled' : 'closed', 'Прекращение обслуживания')
    if (!unsent) db.notice(null, 'Проверить операцию закрытой компании', p.id, 'finance')
  }
  if (
    db.one(
      "SELECT 1 FROM orders WHERE company=? AND status IN ('paid','working','changes','review')",
      id,
    )
  )
    db.notice(null, 'Проверить незавершённые работы', 'Компания закрыта · ' + id, 'finance')
  db.run('UPDATE payments SET url=NULL,method=NULL WHERE company=?', id)
  db.run('DELETE FROM inbox WHERE id IN (SELECT id FROM jobs WHERE company=?)', id)
  db.run('DELETE FROM challenges WHERE tenant=?', id)
  db.run('INSERT OR IGNORE INTO retired_slugs VALUES(?,?)', db.hash('slug', c.slug), db.now)
  for (const table of [
    'bindings',
    'renewal_notices',
    'jobs',
    'links',
    'submissions',
    'projects',
    'activity',
    'disputes',
    'quota',
    'leads',
    'support',
    'private_notes',
    'connections',
    'domains',
    'domain_requests',
    'invites',
    'members',
    'notices',
    'releases',
    'deliveries',
    'order_history',
    'orders',
    'catalogs',
    'assets',
    'events',
    'operating_costs',
    'rehearsals',
    'data_totals',
    'metrics',
  ])
    db.run('DELETE FROM ' + table + ' WHERE company=?', id)
  db.run(
    `UPDATE companies SET deleted=?,updated=?,name='Закрытая компания',slug=?,draft='{}',published=NULL,blocked=1,paused=1,
    integrations=NULL,billing=NULL,auto=0,method=NULL,auto_amount=NULL,auto_policy=NULL,grace_until=0,paid_until=0,theme='forma'
    WHERE id=? AND deleted IS NULL`,
    db.now,
    db.now,
    '~' + id,
    id,
  )
  // Identity HMACs remain for the one-trial rule. Only accounting has access to the retained ledger.
  markRemoved(db, 'company', id, id)
  return recordRequest(db, id, id, 'close', actor)
}

export function forgetUser(db: DB, user: User) {
  const id = user.id
  ensure(
    !db.one("SELECT 1 FROM members WHERE user_id=? AND role='owner'", id),
    'Сначала передайте владение или удалите свои компании.',
    409,
  )
  for (const ch of db.all(
    "SELECT id FROM challenges WHERE subject=? OR (tenant='' AND address_key=?)",
    id,
    db.hash('email', user.email),
  ))
    forgetChallenge(db, ch.id)
  for (const m of db.all('SELECT company FROM members WHERE user_id=?', id)) {
    db.run('UPDATE leads SET manager=NULL WHERE manager=? AND company=?', id, m.company)
    db.audit(m.company, id, 'team.leave', id, 'Профиль удалён')
  }
  db.run("DELETE FROM sessions WHERE user_id=? AND realm='business'", id)
  if (user.email_ok) db.run('DELETE FROM invites WHERE email=?', user.email)
  db.run('DELETE FROM members WHERE user_id=?', id)
  db.run('DELETE FROM users WHERE id=?', id)
  markRemoved(db, 'account', '', id)
  return recordRequest(db, '', id, 'account', id)
}
