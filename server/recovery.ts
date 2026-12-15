import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
  unlinkSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { z } from 'zod'
import { DB, ensure, json } from './db'
import { day, uid, privateDir, type Config } from './config'
import { backupKey, identity, integrity, journalName, readBackup } from './archive'
import { forgetLead, forgetCompany, forgetUser } from './erasure'
import { maintenance } from './retention'
import { emailSchema, idSchema } from './identity'

const journal = z.object({
  through: z.int(),
  instance: idSchema,
  branch: idSchema,
  rows: z.array(
    z.object({
      seq: z.int(),
      company: z.string(),
      subject: z.string(),
      kind: z.string(),
      created: z.int(),
    }),
  ),
})
type Changes = z.infer<typeof journal>
const empty = (db: DB, table: string) => db.value('SELECT count(*) FROM ' + table) === 0
function restriction(db: DB, kind: string, company: string, subject: string) {
  if (
    db.one(
      'SELECT 1 FROM recovery_review WHERE kind=? AND company=? AND subject=? AND resolved IS NULL',
      kind,
      company,
      subject,
    )
  )
    return
  db.run('INSERT INTO recovery_review VALUES(?,?,?,?,?,NULL)', uid(), kind, company, subject, db.now)
}
function replay(db: DB, rows: Changes['rows']) {
  // Wipe retired organisations first. The restored snapshot cannot reactivate one of their employees.
  for (const row of rows.filter((r) => r.kind === 'company')) {
    if (db.one('SELECT 1 FROM companies WHERE id=? AND deleted IS NULL', row.company))
      forgetCompany(db, db.company(row.company), 'restore')
  }
  for (const { kind, company, subject } of rows) {
    if (company && !db.one('SELECT 1 FROM companies WHERE id=? AND deleted IS NULL', company)) continue
    if (kind === 'lead') forgetLead(db, company, subject, 'restore', 'Применение журнала удалений')
    if (kind === 'consent') {
      const version = db.value(
        'SELECT zone_version FROM leads WHERE company=? AND id=? AND deleted IS NULL',
        company,
        subject,
      )
      if (version)
        db.consent(company, subject, 'marketing', version, false, { reason: 'Восстановлен отзыв' })
    }
    if (kind === 'correction') {
      const data = db.one(
        'SELECT contact FROM leads WHERE company=? AND id=? AND deleted IS NULL',
        company,
        subject,
      )
      if (data) {
        const { phone } = db.open<{ phone: string }>(data.contact, 'lead:' + subject)
        db.run(
          'UPDATE leads SET contact=? WHERE company=? AND id=?',
          db.seal({ phone, name: '', comment: '' }, 'lead:' + subject),
          company,
          subject,
        )
        db.notice(
          company,
          'Проверьте исправление',
          'Заявка № ' + subject.slice(0, 8) + ' · предыдущие имя и комментарий очищены.',
          'privacy',
          true,
        )
      }
    }
    if (kind === 'member') {
      const role = db.value<string>(
        'SELECT role FROM members WHERE company=? AND user_id=?',
        company,
        subject,
      )
      if (role === 'owner') restriction(db, 'ownership', company, subject)
      else {
        db.run('DELETE FROM members WHERE company=? AND user_id=?', company, subject)
        db.run('UPDATE leads SET manager=NULL WHERE company=? AND manager=?', company, subject)
      }
    }
    if (kind === 'account') {
      const user = db.one<import('./db').User>('SELECT * FROM users WHERE id=?', subject)
      if (!user) continue
      for (const row of db.all(
        "SELECT company FROM members WHERE user_id=? AND role='owner'",
        subject,
      )) {
        restriction(db, 'ownership', row.company, subject)
        db.run('DELETE FROM members WHERE company=? AND user_id=?', row.company, subject)
      }
      db.run("DELETE FROM recovery_review WHERE kind='profile' AND subject=?", subject)
      forgetUser(db, user)
    }
    if (kind === 'profile' && db.one('SELECT 1 FROM users WHERE id=?', subject))
      restriction(db, 'profile', '', subject)
  }
}
function quarantine(db: DB) {
  for (const table of [
    'sessions',
    'support',
    'challenges',
    'jobs',
    'inbox',
    'invites',
    'links',
    'domains',
    'domain_requests',
    'connections',
    'bindings',
    'renewal_notices',
    'maintenance',
    'backup_history',
    'operator',
  ])
    db.run('DELETE FROM ' + table)
  db.run(
    'UPDATE companies SET auto=0,auto_policy=NULL,auto_amount=NULL,auth_generation=auth_generation+1,method=NULL,integrations=NULL',
  )
  db.run('UPDATE orders SET preview=NULL,link_id=NULL')
  db.run('UPDATE deliveries SET link=NULL')
  // An old outgoing operation can only be resolved by review against the provider, never by creating it again.
  for (const table of ['payments', 'refunds']) {
    db.run(
      'UPDATE ' +
        table +
        " SET state='review',lease=0,problem='Сверьте с провайдером после восстановления' WHERE state IN ('creating','pending','review')",
    )
  }
  db.run(
    "UPDATE payments SET url=NULL,method=NULL,review=CASE WHEN state='review' THEN problem ELSE review END",
  )
  db.run(
    "UPDATE assets SET state='failed',worker=NULL,lease=0,error='Обработка прервана восстановлением' WHERE state IN ('queued','working')",
  )
  db.run('UPDATE vault SET branch=?', uid())
}

export function inspectCopy(db: DB) {
  integrity(db.sql)
  const guard = db.one<{
    marker: string
    report: string
    through: number
    snapshot: number
    restored: number
  }>('SELECT * FROM recovery_guard')
  ensure(guard, 'Копия не находится в изоляции')
  return {
    marker: guard.marker,
    snapshot: guard.snapshot,
    through: guard.through,
    restored: guard.restored,
    ...JSON.parse(guard.report),
    review: db.all('SELECT id,kind,company,subject FROM recovery_review WHERE resolved IS NULL'),
    companies: db.value('SELECT count(*) FROM companies WHERE deleted IS NULL'),
    projects: db.value('SELECT count(*) FROM projects'),
    files: db.value('SELECT count(*) FROM assets'),
    usage: db.value('SELECT coalesce(sum(delta),0) FROM quota'),
    payments: db.value("SELECT count(*) FROM payments WHERE state='succeeded'"),
    pending:
      db.value("SELECT count(*) FROM payments WHERE state='review'") +
      db.value("SELECT count(*) FROM refunds WHERE state='review'"),
  }
}

// No network clients, external work or automatic promotion. The destination must be brand new.
async function restoreCopy(cfg: Config, source: string, destination: string, sidecar?: string) {
  const dir = resolve(destination)
  const partial = join(dir, 'restore.recovery-lock'),
    file = join(dir, 'forma.sqlite')
  const snapshot = await readBackup(cfg, source, partial)
  const db = new DB({ ...cfg, dir, file: partial, automaticBackup: false }, true)
  try {
    integrity(db.sql)
    const expected = identity(db)
    const path = sidecar || join(dirname(source), journalName(db))
    ensure(
      existsSync(path) && statSync(path).size < 64 * 1024 * 1024,
      'Нужен журнал удалений соответствующей базы',
    )
    const data = journal.parse(
      db.open(readFileSync(path, 'utf8'), 'recovery:' + expected.instance + ':' + expected.branch),
    )
    ensure(
      data.branch === expected.branch && data.instance === expected.instance && data.through >= snapshot,
      'Журнал старше копии или от другой установки',
    )
    ensure(
      db.now >= snapshot && db.now - snapshot <= 30 * day,
      'Копия старше установленного окна восстановления или неверное время',
    )
    const seq = db.value('SELECT coalesce(max(seq),0) FROM redactions')
    const rows = data.rows.filter((r) => r.seq > seq)
    const marker = uid()
    db.tx(() => {
      ensure(empty(db, 'recovery_guard'), 'Уже изолированная база')
      const report = { reapplied: rows.length, age: db.now - data.through }
      db.run(
        'INSERT INTO recovery_guard VALUES(1,?,?,?,?,?)',
        snapshot,
        db.now,
        data.through,
        marker,
        json(report),
      )
      replay(db, rows)
      quarantine(db)
      db.audit(null, 'console', 'recovery.isolated', marker, 'Изолированное восстановление', report)
    })
    maintenance(db, true)
    const report = inspectCopy(db)
    db.sql.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    if (cfg.local) {
      writeFileSync(join(dir, 'local.key'), cfg.key.toString('base64url'), { flag: 'wx', mode: 0o600 })
      writeFileSync(join(dir, 'backup.key'), backupKey(cfg).toString('base64url'), {
        flag: 'wx',
        mode: 0o600,
      })
    }
    return { ...report, file }
  } finally {
    db.close()
    // A partial or failed recovery is never placed under the normal database name.
  }
}

function finishCopy(dir: string) {
  const source = join(dir, 'restore.recovery-lock'),
    file = join(dir, 'forma.sqlite')
  ensure(!existsSync(file) && existsSync(source), 'Конфликт путей восстановления')
  renameSync(source, file)
}
export async function restore(cfg: Config, source: string, destination: string, sidecar?: string) {
  const dir = privateDir(destination)
  ensure(!existsSync(dir), 'Нужен новый каталог, без существующих файлов.')
  mkdirSync(dir, { mode: 0o700 })
  try {
    const report = await restoreCopy(cfg, source, dir, sidecar)
    finishCopy(dir)
    return report
  } finally {
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      const partial = join(dir, 'restore.recovery-lock' + suffix)
      if (existsSync(partial)) unlinkSync(partial)
    }
  }
}

// Offline-only correction after independently rechecking the current owner or verified mailbox.
export function resolveReview(db: DB, id: string, value: string) {
  db.tx(() => {
    const row = db.one(
      'SELECT * FROM recovery_review WHERE id=? AND resolved IS NULL',
      idSchema.parse(id),
    )
    ensure(row && db.one('SELECT 1 FROM recovery_guard'), 'Нет такой проверки')
    if (row.kind === 'profile') {
      const email = emailSchema.parse(value)
      ensure(
        !db.one('SELECT id FROM users WHERE email=? AND id<>?', email, row.subject),
        'Почта уже занята',
      )
      // The old password and phone must not regain access. Reset is sent to the newly verified contact.
      db.run(
        'UPDATE users SET email=?,password=?,phone=NULL,phone_key=NULL,email_ok=0,changed=? WHERE id=?',
        email,
        'reset-' + uid(),
        db.now,
        row.subject,
      )
    } else {
      const owner = idSchema.parse(value)
      const u = db.user(owner)
      ensure(u.email_ok && u.phone_key, 'Нужен подтверждённый аккаунт владельца')
      db.run("DELETE FROM members WHERE company=? AND role='owner'", row.company)
      db.run(
        "INSERT INTO members VALUES(?,?,'owner',?) ON CONFLICT(company,user_id) DO UPDATE SET role='owner'",
        row.company,
        owner,
        db.now,
      )
    }
    db.run('UPDATE recovery_review SET resolved=? WHERE id=?', db.now, id)
    db.audit(row.company || null, 'console', 'recovery.resolve', id, 'Личность проверена вне системы', {
      kind: row.kind,
    })
  })
}
export function activate(db: DB, marker: string) {
  const info = inspectCopy(db)
  ensure(
    info.marker === marker && info.review.length === 0,
    'Проверьте номер копии и завершите проверки изменившихся прав.',
  )
  ensure(
    empty(db, 'sessions') &&
      empty(db, 'jobs') &&
      !db.one('SELECT 1 FROM companies WHERE auto=1 OR method IS NOT NULL'),
    'Проверьте изоляцию и платежи до включения',
  )
  db.tx(() => {
    db.run('DELETE FROM recovery_guard')
    db.audit(
      null,
      'console',
      'recovery.activate',
      marker,
      'Проверки восстановления подтверждены вручную',
    )
    db.notice(
      null,
      'Проверка после восстановления',
      'Сверьте платежи, квоту и изменения после снимка. Заново подтвердите домены, каналы, автопродление и права.',
      'ops',
    )
  })
}
