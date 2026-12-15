import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { createCipheriv, createDecipheriv, randomBytes, createHmac, timingSafeEqual } from 'node:crypto'
import { initialPolicy, type Config, type Terms, uid, hour } from './config'

export class Failure extends Error {
  constructor(
    message: string,
    public status = 400,
    public details?: unknown,
  ) {
    super(message)
  }
}
export function ensure(
  condition: unknown,
  message: string,
  status = 400,
  details?: unknown,
): asserts condition {
  if (!condition) throw new Failure(message, status, details)
}
export function equal(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
export const json = JSON.stringify
export function decode<T>(v: string): T {
  return JSON.parse(v) as T
}
export type Realm = 'business' | 'operator'
export type Role = 'owner' | 'editor' | 'manager'
export type Company = {
  id: string
  slug: string
  name: string
  created: number
  updated: number
  draft: string
  revision: number
  published: number | null
  policy: number
  proposed_policy?: number | null
  accepted: number
  bonus: number
  blocked: number
  paused: number
  review: string
  theme: string
  auth_generation: number
  billing_zone: string | null
  paid_until: number
  anchor: number | null
  grace_until: number
  paid_once: number
  auto: number
  method: string | null
  auto_amount: number | null
  auto_policy: number | null
  discount: number
  billing: string | null
  deleted: number | null
  integrations: string | null
}
export type User = {
  id: string
  email: string
  email_ok: number
  phone: string | null
  phone_key: string | null
  password: string
  created: number
  changed: number
}
export type Session = {
  id: string
  user_id: string
  realm: Realm
  created: number
  last_seen: number
  verified: number
  expires: number
  agent: string
}
export type Policy = Terms & { id: number }
export class DB {
  sql: DatabaseSync
  afterCommit?: (db: DB) => void
  private auditCutoff = 0
  constructor(
    public cfg: Config,
    offline = false,
  ) {
    this.sql = new DatabaseSync(cfg.file)
    this.sql.function('audit_cutoff', () => this.auditCutoff)
    this.sql.exec(
      'PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;PRAGMA secure_delete=ON;',
    )
    try {
      this.migrate()
      ensure(
        offline || !this.one('SELECT 1 FROM recovery_guard'),
        'Восстановленная база изолирована. Проверьте отчёт и подтвердите восстановление в консоли.',
      )
    } catch (error) {
      this.sql.close()
      throw error
    }
  }
  get now() {
    return this.cfg.now()
  }
  one<T = Record<string, string>>(query: string, ...params: SQLInputValue[]): T | undefined {
    return this.sql.prepare(query).get(...params) as T | undefined
  }
  all<T = Record<string, string>>(query: string, ...params: SQLInputValue[]): T[] {
    return this.sql.prepare(query).all(...params) as T[]
  }
  value<T = number>(query: string, ...params: SQLInputValue[]): T {
    const row = this.one<Record<string, T>>(query, ...params)
    return (row ? Object.values(row)[0] : undefined) as T
  }
  run(query: string, ...params: SQLInputValue[]) {
    return this.sql.prepare(query).run(...params)
  }
  tx<T>(fn: () => T): T {
    this.sql.exec('BEGIN IMMEDIATE')
    let result: T
    try {
      result = fn()
      if (result instanceof Promise) throw Error('Async operations must run outside SQLite transactions')
      this.sql.exec('COMMIT')
    } catch (error) {
      this.afterCommit = undefined
      this.sql.exec('ROLLBACK')
      throw error
    }
    const handler = this.afterCommit
    this.afterCommit = undefined
    // A failed sidecar write must never make a committed erasure look like a rolled-back request.
    if (handler)
      try {
        handler(this)
      } catch {
        console.error('Не удалось обновить журнал восстановления')
      }
    return result
  }
  private migrate() {
    const base = new URL('./migrations/', import.meta.url)
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, created INTEGER NOT NULL) STRICT',
    )
    this.tx(() => {
      for (const name of readdirSync(base)
        .filter((x) => /^\d+[-\w]+\.sql$/.test(x))
        .sort()) {
        if (this.one('SELECT name FROM migrations WHERE name=?', name)) continue
        this.sql.exec(readFileSync(new URL(name, base), 'utf8'))
        if (name === '006-lifecycle.sql') {
          for (const row of this.all('SELECT id,company,contact_key FROM leads')) {
            const key = this.hash('contact:' + row.company, row.contact_key)
            this.run('UPDATE leads SET contact_key=? WHERE id=? AND company=?', key, row.id, row.company)
            this.run(
              'UPDATE quota SET contact_key=? WHERE lead=? AND company=?',
              key,
              row.id,
              row.company,
            )
          }
          for (const j of this.all(
            "SELECT id,payload FROM jobs WHERE payload<>'' AND type IN ('sms','mail')",
          )) {
            const code = this.open<{ challenge?: string }>(j.payload, 'job:' + j.id).challenge
            if (code) this.run('UPDATE jobs SET challenge=? WHERE id=?', code, j.id)
          }
        }
        this.run('INSERT INTO migrations VALUES(?,?)', name, this.now)
      }
      this.sql.exec(
        'CREATE TABLE IF NOT EXISTS environment (id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL, check_key TEXT NOT NULL) STRICT',
      )
      const signature = this.hash('environment', this.cfg.mode)
      this.run('INSERT OR IGNORE INTO environment VALUES(1,?,?)', this.cfg.mode, signature)
      ensure(
        this.value<string>('SELECT check_key FROM environment') === signature,
        'Другая среда или ключ базы',
      )
      if (!this.one('SELECT id FROM policies'))
        this.run(
          'INSERT INTO policies(created,settings,reason) VALUES(?,?,?)',
          this.now,
          json(initialPolicy(this.cfg.local)),
          'Первичная настройка',
        )
    })
  }
  hash(scope: string, data: string) {
    return createHmac('sha256', this.cfg.key)
      .update(scope + '\0' + data)
      .digest('hex')
  }
  seal(value: unknown, scope: string) {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', this.cfg.key, iv)
    cipher.setAAD(Buffer.from(scope))
    const bytes = Buffer.concat([cipher.update(json(value)), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64url')
  }
  open<T = string>(data: string, scope: string): T {
    const bytes = Buffer.from(data, 'base64url')
    const cipher = createDecipheriv('aes-256-gcm', this.cfg.key, bytes.subarray(0, 12))
    cipher.setAAD(Buffer.from(scope))
    cipher.setAuthTag(bytes.subarray(12, 28))
    return decode<T>(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString())
  }
  company(id: string) {
    const row = this.one<Company>('SELECT * FROM companies WHERE id=? AND deleted IS NULL', id)
    ensure(row, 'Компания недоступна', 404)
    return row
  }
  // An erased tenant never becomes accessible again. Its paid transactions can still be reconciled or refunded.
  ledgerCompany(id: string) {
    const row = this.one<Company>('SELECT * FROM companies WHERE id=?', id)
    ensure(row, 'Не найдена учётная запись платежа', 404)
    return row
  }
  expireAudit() {
    this.auditCutoff = this.financialCutoff()
    try {
      return this.run(
        'DELETE FROM audit WHERE created<? AND NOT EXISTS(SELECT 1 FROM legal_holds h WHERE h.company=audit.company AND h.expires>?)',
        this.auditCutoff,
        this.now,
      ).changes
    } finally {
      this.auditCutoff = 0
    }
  }
  financialCutoff() {
    const year = new Date(this.now).getUTCFullYear()
    return Date.UTC(year - this.cfg.recordYears, 0, 1)
  }
  user(id: string) {
    const row = this.one<User>('SELECT * FROM users WHERE id=?', id)
    ensure(row, 'Войдите заново', 401)
    ensure(
      !this.one(
        "SELECT 1 FROM recovery_review WHERE subject=? AND kind='profile' AND resolved IS NULL",
        id,
      ),
      'Изменения профиля требуют проверки после восстановления',
      423,
    )
    return row
  }
  terms(id?: number) {
    const row = id
      ? this.one<{ id: number; settings: string }>('SELECT * FROM policies WHERE id=?', id)
      : this.one<{ id: number; settings: string }>('SELECT * FROM policies ORDER BY id DESC LIMIT 1')
    ensure(row, 'Версия условий не найдена', 404)
    return { privacy: '', consent: '', ...decode<Partial<Terms>>(row.settings), id: row.id } as Policy
  }
  audit(
    company: string | null,
    actor: string,
    action: string,
    object: string,
    reason: string,
    changes: unknown = {},
  ) {
    this.run(
      'INSERT INTO audit(company,actor,action,object,reason,changes,created) VALUES(?,?,?,?,?,?,?)',
      company,
      actor,
      action,
      object,
      reason,
      json(changes),
      this.now,
    )
  }
  consent(
    company: string | null,
    subject: string,
    purpose: string,
    version: string | number,
    decision: boolean,
    details: unknown = {},
  ) {
    this.run(
      'INSERT INTO consents(company,subject,purpose,version,decision,created,details) VALUES(?,?,?,?,?,?,?)',
      company,
      subject,
      purpose,
      String(version),
      Number(decision),
      this.now,
      json(details),
    )
  }
  notice(company: string | null, title: string, body: string, link = '', ownerOnly = false) {
    this.run(
      'INSERT INTO notices(id,company,title,body,created,owner_only,link) VALUES(?,?,?,?,?,?,?)',
      uid(),
      company,
      title,
      body,
      this.now,
      +ownerOnly,
      link,
    )
  }
  enqueue(
    company: string | null,
    type: string,
    payload: unknown,
    dedup: string | null = null,
    due = this.now,
  ) {
    const id = uid()
    const challenge = (payload as { challenge?: string })?.challenge
    this.run(
      "INSERT INTO jobs(id,company,type,payload,state,created,due,dedup,challenge) VALUES(?,?,?,?,'queued',?,?,?,?) ON CONFLICT(dedup) DO NOTHING",
      id,
      company,
      type,
      this.seal(payload, 'job:' + id),
      this.now,
      due,
      dedup,
      challenge || null,
    )
    return id
  }
  // Atomic per-key counters. A shared IP may slow requests but never establishes business identity.
  limit(key: string, max: number, period: number) {
    const digest = this.hash('limit', key)
    const result = this.one<{ count: number }>(
      `INSERT INTO limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET
    count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,
    expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING count`,
      digest,
      this.now + period,
      this.now,
      this.now,
    )!
    ensure(result.count <= max, 'Слишком много попыток. Попробуйте позже.', 429)
    return result.count
  }
  usage(key: string) {
    const r = this.one<{ count: number; expires: number }>(
      'SELECT count,expires FROM limits WHERE key=? AND expires>?',
      this.hash('limit', key),
      this.now,
    )
    return r || { count: 0, expires: 0 }
  }
  metric(company: string, name: string, duration: number, error = false) {
    this.run(
      `INSERT INTO metrics VALUES(?,?,?,1,?,?,?) ON CONFLICT(hour,company,name) DO UPDATE SET
      count=count+1,failures=failures+excluded.failures,total=total+excluded.total,maximum=max(maximum,excluded.maximum)`,
      Math.floor(this.now / hour) * hour,
      company,
      name,
      +error,
      duration,
      duration,
    )
  }
  close() {
    this.sql.close()
  }
}
