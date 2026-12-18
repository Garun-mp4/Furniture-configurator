import { smsAvailable } from './budget'
import { randomBytes, randomInt, scrypt } from 'node:crypto'
import { TOTP, Secret } from 'otpauth'
import { z } from 'zod'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { DB, ensure, equal, type Realm, type Role, type Session } from './db'
import { uid, token, day, hour, minute } from './config'

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254))
export const passwordSchema = z.string().min(12, 'Пароль должен содержать минимум 12 символов').max(128)
export const codeSchema = z.string().regex(/^\d{6}$/, 'Нужны шесть цифр')
export const idSchema = z.string().regex(/^[a-f0-9]{32}$/)
export const phoneSchema = z
  .string()
  .trim()
  .max(32)
  .regex(/^\+?[\d\s()\-]+$/)
  .transform((v) => {
    const n = v.replace(/\D/g, '')
    return n.length === 10 ? '+7' + n : '+' + n.replace(/^8(?=\d{10}$)/, '7')
  })
  .pipe(z.string().regex(/^\+7[349]\d{9}$/, 'Укажите номер в формате +7 900 000-00-00'))
export const mask = (value: string) => value.slice(0, 2) + ' ••• ••• ' + value.slice(-4)
export async function hashPassword(value: string, salt = randomBytes(16).toString('hex')) {
  const bytes = await new Promise<Buffer>((resolve, reject) =>
    scrypt(value, salt, 64, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 }, (e, result) =>
      e ? reject(e) : resolve(result),
    ),
  )
  return salt + '.' + bytes.toString('hex')
}
export async function verifyPassword(value: string, stored?: string) {
  const derived = await hashPassword(value, stored?.split('.')[0])
  return !!stored && equal(derived, stored)
}

const cookie = (db: DB, realm: Realm) => (db.cfg.local ? '' : '__Host-') + 'forma_' + realm
export function loginSession(
  db: DB,
  req: FastifyRequest,
  res: FastifyReply,
  user: string,
  realm: Realm,
) {
  const secret = token(),
    life = realm === 'business' ? day * 30 : hour * 4
  const hash = db.hash(realm, secret)
  db.run(
    'INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?)',
    uid(),
    hash,
    user,
    realm,
    db.now,
    db.now,
    db.now + life,
    0,
    String(req.headers['user-agent'] || '').slice(0, 160),
  )
  res.setCookie(cookie(db, realm), secret, {
    httpOnly: true,
    secure: !db.cfg.local,
    path: '/',
    sameSite: 'strict',
    maxAge: life / 1000,
  })
}
export function session(db: DB, req: FastifyRequest, realm: Realm = 'business') {
  const secret = req.cookies[cookie(db, realm)]
  const s =
    secret &&
    db.one<Session>(
      'SELECT * FROM sessions WHERE token=? AND realm=? AND expires>?',
      db.hash(realm, secret),
      realm,
      db.now,
    )
  ensure(s, 'Войдите в аккаунт', 401)
  if (realm === 'business') db.user(s.user_id)
  if (db.now - s.last_seen > minute) db.run('UPDATE sessions SET last_seen=? WHERE id=?', db.now, s.id)
  return s
}
export function logout(db: DB, res: FastifyReply, s: Session, all = false) {
  if (all) db.run('DELETE FROM sessions WHERE realm=? AND user_id=?', s.realm, s.user_id)
  else db.run('DELETE FROM sessions WHERE id=?', s.id)
  res.clearCookie(cookie(db, s.realm), {
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    secure: !db.cfg.local,
  })
}
export function member(db: DB, req: FastifyRequest, roles: Role[] = ['owner', 'editor', 'manager']) {
  const s = session(db, req)
  const { company } = z.object({ company: idSchema }).parse(req.params)
  const role = db.value<Role>(
    'SELECT role FROM members WHERE company=? AND user_id=?',
    company,
    s.user_id,
  )
  ensure(roles.includes(role), 'Нет доступа к этой компании', 403)
  const c = db.company(company)
  ensure(
    !db.one(
      "SELECT 1 FROM recovery_review WHERE company=? AND kind='ownership' AND resolved IS NULL",
      company,
    ),
    'Доступ временно закрыт до проверки владения после восстановления',
    423,
  )
  req.accounted = c.id
  return { s, c, role, user: db.user(s.user_id) }
}

type Operator = { login: string; password: string; secret: string; recovery: string; last_step: number }
function totp(login: string, secret: string) {
  return new TOTP({
    issuer: 'Forma',
    label: login,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secret),
  })
}
export async function provision(db: DB, login: string, password: string, recoveryKey?: string) {
  login = emailSchema.parse(login)
  const hash = await hashPassword(passwordSchema.parse(password))
  const secret = new Secret({ size: 20 }).base32
  const recovery = token()
  db.tx(() => {
    const current = db.one<Operator>('SELECT * FROM operator')
    if (current) {
      ensure(
        recoveryKey && equal(current.recovery, db.hash('recovery', recoveryKey)),
        'Владелец уже создан. Нужен ключ восстановления.',
        403,
      )
      db.run("DELETE FROM sessions WHERE realm='operator'")
      db.run('DELETE FROM operator')
    } else ensure(!recoveryKey, 'Владелец ещё не создан')
    db.run(
      'INSERT INTO operator(id,login,password,secret,recovery) VALUES(1,?,?,?,?)',
      login,
      hash,
      db.seal(secret, 'operator'),
      db.hash('recovery', recovery),
    )
    db.audit(
      null,
      'console',
      current ? 'operator.recover' : 'operator.create',
      'operator',
      'Локальная консоль',
    )
  })
  return { uri: totp(login, secret).toString(), recovery }
}
export async function verifyOperator(db: DB, login: string, password: string, code: string) {
  const row = db.one<Operator>('SELECT * FROM operator')
  const good = await verifyPassword(password, row?.password)
  const fail = 'Проверьте логин, пароль и новый код из приложения'
  ensure(row && good && equal(row.login, login), fail, 401)
  const diff = totp(login, db.open(row.secret, 'operator')).validate({
    token: code,
    window: 1,
    timestamp: db.now,
  })
  ensure(diff !== null, fail, 401)
  const step = Math.floor(db.now / 30000) + diff
  ensure(
    db.run('UPDATE operator SET last_step=? WHERE password=? AND last_step<?', step, row.password, step)
      .changes === 1,
    fail,
    401,
  )
}
export function operator(db: DB, req: FastifyRequest, sensitive = false) {
  const s = session(db, req, 'operator')
  if (sensitive)
    ensure(
      s.verified > 0 && s.verified > db.now - 5 * minute,
      'Повторите вход с новым кодом для подтверждения действия',
      428,
    )
  return s
}

type Purpose = 'email' | 'phone' | 'reset' | 'lead' | 'privacy' | 'owner-delete' | 'account-delete'
export const resetError = 'Проверьте почту и код. Если код истёк, запросите новый.'
type Challenge = {
  id: string
  purpose: Purpose
  tenant: string
  subject: string
  address_key: string
  address: string
  digest: string
  created: number
  expires: number
  attempts: number
  verified: number | null
  used: number | null
  context: string
}
type RequestCode = {
  purpose: Purpose
  tenant: string
  subject: string
  address: string
  ip: string
  context?: object
}
export function sendCode(db: DB, input: RequestCode) {
  const { purpose, tenant, subject, address, ip } = input
  const sms = purpose === 'phone' || purpose === 'lead' || purpose === 'privacy'
  const rules = tenant ? db.terms(db.company(tenant).policy) : db.terms()
  const key = db.hash(sms ? 'phone' : 'email', address)
  const id = uid(),
    code = randomInt(1000000).toString().padStart(6, '0')
  const expires = db.now + rules.otpMinutes * minute
  const wait = 60
  ensure(
    db.cfg.local || (sms ? db.cfg.sms : db.cfg.smtp && db.cfg.from),
    'Канал подтверждения временно недоступен. Повторите позже.',
    503,
  )
  db.limit('send:' + key, 1, wait * 1000)
  db.limit('hour:' + key, 6, hour)
  db.limit('network:' + ip, 60, hour)
  // Apply the same cooldown and channel checks even when there is no account.
  if (purpose === 'reset' && !subject) return { id, expires, wait }
  db.tx(() => {
    db.run(
      'UPDATE challenges SET used=? WHERE purpose=? AND tenant=? AND subject=? AND address_key=? AND used IS NULL',
      db.now,
      purpose,
      tenant,
      subject,
      key,
    )
    if (sms) smsAvailable(db, tenant || null)
    db.run(
      'INSERT INTO challenges(id,purpose,tenant,subject,address_key,address,digest,created,expires,context) VALUES(?,?,?,?,?,?,?,?,?,?)',
      id,
      purpose,
      tenant,
      subject,
      key,
      db.seal(address, 'address:' + id),
      db.hash('otp:' + id, code),
      db.now,
      expires,
      db.seal(input.context ?? {}, 'context:' + id),
    )
    db.enqueue(tenant || null, sms ? 'sms' : 'mail', {
      address,
      code,
      challenge: id,
      expires,
      title: 'Подтверждение Forma',
    })
  })
  return { id, expires, wait }
}
// Failed attempts persist even when later actions cannot be committed.
export function checkCode(
  db: DB,
  id: string,
  code: string,
  purpose: Purpose,
  tenant: string,
  subject: string,
  address?: string,
) {
  const c = db.one<Challenge>(
    'SELECT * FROM challenges WHERE id=? AND tenant=? AND subject=? AND purpose=?',
    id,
    tenant,
    subject,
    purpose,
  )
  const rules = tenant ? db.terms(db.company(tenant).policy) : db.terms()
  ensure(
    c && !c.verified && !c.used && c.expires > db.now && c.attempts < rules.attempts,
    purpose === 'reset' ? resetError : 'Код истёк или уже использован. Запросите новый.',
    410,
  )
  db.run('UPDATE challenges SET attempts=attempts+1 WHERE id=?', id)
  const actual = db.open(c.address, 'address:' + id)
  ensure(
    (!address || actual === address) && equal(c.digest, db.hash('otp:' + id, code)),
    purpose === 'reset' ? resetError : 'Неверный код или контакт',
    purpose === 'reset' ? 410 : 400,
  )
  const proof = token()
  ensure(
    db.run(
      "UPDATE challenges SET verified=?,proof=?,digest='',expires=? WHERE id=? AND verified IS NULL AND used IS NULL AND attempts<=?",
      db.now,
      db.hash('proof', proof),
      db.now + 15 * minute,
      id,
      rules.attempts,
    ).changes === 1,
    'Повторите подтверждение',
    409,
  )
  return { proof, actual, c }
}
export function proofOf(db: DB, proof: string, tenant: string, purpose: Purpose) {
  const c = db.one<Challenge>(
    'SELECT * FROM challenges WHERE proof=? AND tenant=? AND purpose=? AND verified IS NOT NULL AND used IS NULL AND expires>?',
    db.hash('proof', proof),
    tenant,
    purpose,
    db.now,
  )
  ensure(c, 'Подтвердите номер заново', 410)
  return c
}
export function consume(db: DB, id: string) {
  ensure(
    db.run(
      "UPDATE challenges SET used=?,address='',context='',digest='',proof=NULL WHERE id=? AND used IS NULL AND verified IS NOT NULL",
      db.now,
      id,
    ).changes === 1,
    'Код уже использован',
    409,
  )
}
