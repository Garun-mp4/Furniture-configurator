import { day } from './config'
import { DB, ensure } from './db'

export function smsCeiling(db: DB) {
  const reduced = db.value<number | null>('SELECT sms_cap FROM safety WHERE id=1')
  return Math.min(db.cfg.smsCap, reduced ?? db.cfg.smsCap)
}
const message = 'Временно приостановлена отправка кодов. Сохраните проект и попробуйте позже.'
export function smsAvailable(db: DB, company: string | null, queued = true) {
  // Incoming requests and the worker both check the available budget inside a write transaction.
  // An attempt is spent only just before contacting the provider. A retry or reclaimed lease spends another.
  const waiting = (id?: string) =>
    queued
      ? db.value(
          `SELECT count(*) FROM jobs j JOIN challenges c ON c.id=j.challenge
    WHERE j.type='sms' AND j.state='queued' AND c.used IS NULL AND c.verified IS NULL AND c.expires>?
    AND (? IS NULL OR j.company=?)`,
          db.now,
          id ?? null,
          id ?? null,
        )
      : 0
  ensure(db.usage('sms:all').count + waiting() < smsCeiling(db), message, 429)
  if (company)
    ensure(
      db.usage('sms:' + company).count + waiting(company) <
        db.terms(db.company(company).policy).smsPerDay,
      message,
      429,
    )
}
export function spendSms(db: DB, company: string | null) {
  db.tx(() => {
    smsAvailable(db, company, false)
    const cap = smsCeiling(db)
    const n = db.limit('sms:all', cap, day)
    if (n === Math.ceil(cap * 0.8) || n === cap)
      db.notice(null, 'Расход SMS', n + ' из ' + cap + ' попыток за сутки', 'ops')
    if (company) {
      const max = db.terms(db.company(company).policy).smsPerDay
      const used = db.limit('sms:' + company, max, day)
      if (used === Math.ceil(max * 0.8) || used === max) {
        db.notice(
          null,
          'Расход SMS компании',
          company + ' · ' + used + ' из ' + max + ' попыток за сутки',
          'ops',
        )
        db.notice(
          company,
          'Расход SMS',
          used +
            ' из ' +
            max +
            ' попыток за сутки. При достижении лимита отправка кодов приостановится.',
          'billing',
          true,
        )
      }
    }
  })
}
