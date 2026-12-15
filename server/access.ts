import { DB, type Company, type Policy } from './db'
export const states = {
  draft: 'Черновик',
  trial: 'Тест',
  limit: 'Лимит исчерпан',
  paid: 'Оплачено',
  grace: 'Льготный период',
  expired: 'Срок истёк',
  blocked: 'Заблокировано',
}
export type Mode = keyof typeof states
export function rights(c: Company, policy: Policy, used: number, now: number) {
  const capacity = policy.quota + c.bonus
  const remaining = Math.max(0, capacity - used)
  const paid = c.paid_until > now
  const grace = !!c.paid_once && !paid && c.grace_until > now
  const restricted = !!(c.deleted || c.blocked)
  const mode: Mode = restricted
    ? 'blocked'
    : paid
      ? 'paid'
      : grace
        ? 'grace'
        : c.paid_once
          ? 'expired'
          : !remaining
            ? 'limit'
            : c.published
              ? 'trial'
              : 'draft'
  const editable = !['limit', 'expired', 'blocked'].includes(mode)
  const visible = !!c.published && !restricted
  const accepting = visible && editable && !c.paused && (paid || grace || c.review === 'ok')
  return {
    mode,
    label: states[mode],
    capacity,
    remaining,
    used,
    paid,
    grace,
    visible,
    accepting,
    chargeQuota: accepting && mode === 'trial',
    publish: editable,
    upload: editable,
    edit: editable,
    export: !c.deleted,
    contacts: !c.deleted,
    unpublish: !c.deleted,
    manageLeads: !c.deleted,
  }
}
export function access(db: DB, c: Company) {
  const used = db.value('SELECT coalesce(sum(delta),0) FROM quota WHERE company=?', c.id)
  return rights(c, db.terms(c.policy), used, db.now)
}
export function rememberIdentity(db: DB, c: Company, kind: string, value: string) {
  const fingerprint = db.hash('identity:' + kind, value.trim().toLowerCase())
  const match = !!db.one(
    'SELECT 1 FROM identities WHERE fingerprint=? AND company<>?',
    fingerprint,
    c.id,
  )
  const known = !!db.one('SELECT 1 FROM identities WHERE fingerprint=? AND company=?', fingerprint, c.id)
  db.run('INSERT OR IGNORE INTO identities VALUES(?,?,?,?)', fingerprint, c.id, kind, db.now)
  if (match && !known && !c.paid_once) {
    db.run("UPDATE companies SET review='pending' WHERE id=?", c.id)
    db.audit(c.id, 'system', 'trial.review', c.id, 'Совпадение подтверждённых данных', { kind })
    db.notice(
      null,
      'Проверка права на тест',
      c.name + ' · совпадение данных (' + kind + ')',
      'companies',
    )
    db.notice(
      c.id,
      'Нужна проверка бизнеса',
      'Данные совпали с существующим бизнесом. Отправьте пояснение владельцу платформы.',
      'team',
      true,
    )
  }
}
export function checkIdentity(db: DB, c: Company) {
  const owner = db.user(
    db.value<string>("SELECT user_id FROM members WHERE company=? AND role='owner'", c.id),
  )
  if (owner.email_ok) rememberIdentity(db, c, 'email', owner.email)
  if (owner.phone_key) rememberIdentity(db, c, 'phone', owner.phone_key)
  if (owner.email_ok && owner.phone_key)
    db.run("UPDATE companies SET review='ok' WHERE id=? AND review='new'", c.id)
  return owner
}
export function stopRenewal(db: DB, c: Company, actor: string, reason: string, forget = false) {
  db.run(
    'UPDATE companies SET auto=0,auth_generation=auth_generation+1,method=CASE WHEN ? THEN NULL ELSE method END WHERE id=?',
    +forget,
    c.id,
  )
  db.run(
    "UPDATE bindings SET state='canceled',url=NULL,external=NULL,updated=? WHERE company=? AND state IN ('creating','pending')",
    db.now,
    c.id,
  )
  db.consent(c.id, actor, 'auto', c.auto_policy || c.policy, false, { reason })
  db.audit(c.id, actor, 'auto.stop', c.id, reason, { previous: !!c.auto, forget })
}
