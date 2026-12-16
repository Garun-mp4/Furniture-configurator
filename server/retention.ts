import { DB } from './db'
import { day, hour, minute } from './config'
import { forgetLead, forgetChallenge } from './erasure'

function oldTransactions(db: DB) {
  const before = db.financialCutoff()
  const payments = db.all<{ id: string; confirmed: number | null; amount: number; state: string }>(
    `SELECT id,confirmed,amount,state FROM payments p
    WHERE state IN ('succeeded','canceled') AND review IS NULL AND updated<? AND coalesce(period_end,0)<?
    AND NOT EXISTS (SELECT 1 FROM legal_holds h WHERE h.company=p.company AND h.expires>?)
    AND NOT EXISTS (SELECT 1 FROM financial_documents d WHERE d.payment=p.id AND d.created>=?)
    AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.payment=p.id AND (r.updated>=? OR r.state NOT IN ('succeeded','canceled')))
    ORDER BY created LIMIT 200`,
    before,
    before,
    db.now,
    before,
    before,
  )
  for (const p of payments) {
    if (p.confirmed && p.state === 'succeeded') {
      const net =
        p.amount -
        db.value(
          "SELECT coalesce(sum(amount),0) FROM refunds WHERE payment=? AND state='succeeded'",
          p.id,
        )
      db.run(
        `INSERT INTO data_totals VALUES('',?,'cash',?) ON CONFLICT(company,period,kind) DO UPDATE SET quantity=quantity+excluded.quantity`,
        Date.UTC(new Date(p.confirmed).getUTCFullYear(), 0, 1),
        net,
      )
    }
    for (const table of ['bank_references', 'simulation']) {
      const column = table === 'bank_references' ? 'object' : 'id'
      db.run(
        'DELETE FROM ' +
          table +
          ' WHERE ' +
          column +
          '=? OR ' +
          column +
          ' IN (SELECT id FROM refunds WHERE payment=?)',
        p.id,
        p.id,
      )
    }
    for (const table of ['refunds', 'payment_events', 'financial_documents'])
      db.run('DELETE FROM ' + table + ' WHERE payment=?', p.id)
    db.run('DELETE FROM payments WHERE id=?', p.id)
  }
  for (const table of ['consents', 'privacy']) {
    db.run(
      'DELETE FROM ' +
        table +
        ' WHERE created<? AND NOT EXISTS (SELECT 1 FROM legal_holds h WHERE h.company=' +
        table +
        '.company AND h.expires>?)',
      before,
      db.now,
    )
  }
  db.expireAudit()
  db.run('DELETE FROM legal_holds WHERE expires<=?', db.now)
  return payments.length
}

// Shared by retention and explicit removal. Include hidden blocks, disabled widgets and past renders.
export const unreferencedMedia = `instr(c.draft,a.id)=0
    AND NOT EXISTS(SELECT 1 FROM releases r WHERE r.company=a.company AND instr(r.snapshot,a.id)>0)
    AND NOT EXISTS(SELECT 1 FROM catalogs p WHERE p.company=a.company AND instr(p.snapshot,a.id)>0)
    AND NOT EXISTS(SELECT 1 FROM links l WHERE l.company=a.company AND instr(l.target,a.id)>0)
    AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.company=a.company AND instr(o.files,a.id)>0)
    AND NOT EXISTS(SELECT 1 FROM deliveries d WHERE d.company=a.company AND instr(d.payload,a.id)>0)`

function oldCatalog(db: DB) {
  // Never discard a release needed by a project or a file needed by any current or historical rendering.
  const before = db.now - 365 * day
  db.run(
    `DELETE FROM releases WHERE id IN (SELECT r.id FROM releases r JOIN companies c ON c.id=r.company
    WHERE r.created<? AND c.published IS NOT r.id AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.release=r.id)
    ORDER BY r.created LIMIT 250)`,
    before,
  )
  db.run(
    `DELETE FROM catalogs WHERE created<? AND id NOT IN (SELECT max(id) FROM catalogs GROUP BY company)`,
    before,
  )
  const closed = db.all(
    `SELECT id,company FROM orders WHERE updated<? AND status IN ('cancelled','rejected','refunded','done') LIMIT 100`,
    before,
  )
  for (const o of closed) {
    db.run('DELETE FROM order_history WHERE company=? AND order_id=?', o.company, o.id)
    db.run('DELETE FROM deliveries WHERE company=? AND order_id=?', o.company, o.id)
    db.run('DELETE FROM orders WHERE company=? AND id=?', o.company, o.id)
  }
  const files = db.all(
    `SELECT a.id,a.company FROM assets a JOIN companies c ON c.id=a.company
    WHERE (a.archived<? OR (a.created<? AND a.state IN ('failed','cancelled')) OR
      (a.production IS NOT NULL AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=a.production AND o.company=a.company)))
    AND ${unreferencedMedia}
    LIMIT 15`,
    db.now - 30 * day,
    db.now - 7 * day,
  )
  for (const f of files) db.run('DELETE FROM assets WHERE company=? AND id=?', f.company, f.id)
  return files.length
}
export function maintenance(db: DB, force = false) {
  return db.tx(() => {
    const last = db.value('SELECT last FROM maintenance WHERE name=?', 'cleanup') || 0
    if (!force && db.now - last < minute) return
    for (const table of ['sessions', 'limits', 'support', 'inbox', 'links'])
      db.run('DELETE FROM ' + table + ' WHERE expires<=?', db.now)
    db.run('DELETE FROM links WHERE revoked IS NOT NULL')
    for (const c of db.all(
      'SELECT id FROM challenges WHERE expires<=? OR used IS NOT NULL LIMIT 500',
      db.now,
    ))
      forgetChallenge(db, c.id)
    db.run("INSERT OR REPLACE INTO maintenance VALUES('cleanup',?)", db.now)
    const previous = db.value("SELECT last FROM maintenance WHERE name='retention'") || 0
    if (!force && db.now - previous < hour) return
    const cutoff = db.now - 90 * day
    db.run(
      `INSERT INTO data_totals(company,period,kind,quantity)
      SELECT company,cast(created/? AS INTEGER)*?,kind,count(*) FROM events WHERE created<? GROUP BY company,cast(created/? AS INTEGER),kind
      ON CONFLICT(company,period,kind) DO UPDATE SET quantity=quantity+excluded.quantity`,
      day,
      day,
      cutoff,
      day,
    )
    db.run('DELETE FROM events WHERE created<?', cutoff)
    db.run("DELETE FROM data_totals WHERE period<? AND kind<>'cash'", db.now - 730 * day)
    db.run('DELETE FROM submissions WHERE created<?', db.now - 7 * day)
    db.run(
      'DELETE FROM invites WHERE expires<? OR revoked<? OR used<?',
      db.now - day,
      db.now - day,
      db.now - day,
    )
    db.run(
      "DELETE FROM jobs WHERE created<? AND state IN ('done','failed','skipped') AND id NOT IN (SELECT mail FROM renewal_notices WHERE mail IS NOT NULL AND period_end>?)",
      db.now - 30 * day,
      db.now,
    )
    db.run("UPDATE jobs SET payload='' WHERE state='failed' AND created<?", db.now - 7 * day)
    db.run('DELETE FROM metrics WHERE hour<?', cutoff)
    db.run('DELETE FROM notices WHERE created<?', cutoff)
    db.run('DELETE FROM renewal_notices WHERE period_end<?', cutoff)
    db.run(
      'DELETE FROM domain_requests WHERE created<? AND NOT EXISTS (SELECT 1 FROM domains d WHERE d.host=domain_requests.host AND d.company=domain_requests.company)',
      db.now - 30 * day,
    )
    db.run("DELETE FROM bindings WHERE updated<? AND state IN ('canceled','succeeded')", cutoff)
    db.run('DELETE FROM redactions WHERE created<?', db.now - 90 * day)
    db.run('DELETE FROM private_notes WHERE done IS NOT NULL AND done<?', db.now - 365 * day)
    const leads = db.all(
      `SELECT l.company,l.id FROM leads l JOIN policies p ON p.id=l.policy WHERE l.deleted IS NULL
      AND l.updated+json_extract(p.settings,'$.retentionDays')*?<=? ORDER BY l.updated LIMIT 200`,
      day,
      db.now,
    )
    for (const l of leads) forgetLead(db, l.company, l.id, 'system', 'Истёк согласованный срок хранения')
    db.run(
      `DELETE FROM leads WHERE deleted IS NOT NULL AND deleted<? AND trial=0
      AND NOT EXISTS(SELECT 1 FROM disputes d WHERE d.lead=leads.id)`,
      cutoff,
    )
    const result = { leads: leads.length, files: oldCatalog(db), payments: oldTransactions(db) }
    if (result.leads || result.files || result.payments)
      db.audit(null, 'system', 'retention.expire', 'maintenance', 'Истекли сроки хранения', result)
    db.run("INSERT OR REPLACE INTO maintenance VALUES('retention',?)", db.now)
    return result
  })
}
