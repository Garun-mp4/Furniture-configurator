import { DB, type Company } from './db'
import { day, hour, minute } from './config'
import {
  createPayment,
  cancel,
  failedRenewal,
  monthly,
  timeZone,
  unsettled,
  method,
  type Payment,
} from './accounting'
import { shopId, type Gateway } from './gateway'
import { sync } from './reconcile'
import { stopRenewal } from './access'
import { notify } from './jobs'

function schedule(db: DB, c: Company) {
  const remaining = c.paid_until - db.now
  const amount = monthly(db, c)
  const time = timeZone(c)
  const date = (at: number) =>
    new Date(at).toLocaleString('ru-RU', { timeZone: time, dateStyle: 'long', timeStyle: 'short' })
  const total = amount ? (amount / 100).toLocaleString('ru-RU') + ' ₽' : ''
  const m = method(db, c)
  const reminder = (kind: string, title: string, text: string) => {
    const args = [c.id, c.paid_until, c.auth_generation, kind] as const
    if (
      db.run(
        'INSERT OR IGNORE INTO renewal_notices(company,period_end,generation,kind,created) VALUES(?,?,?,?,?)',
        ...args,
        db.now,
      ).changes
    ) {
      const mail = notify(db, c.id, title, text, 'billing', true)
      db.run(
        'UPDATE renewal_notices SET mail=? WHERE company=? AND period_end=? AND generation=? AND kind=?',
        mail,
        ...args,
      )
    }
  }
  if (
    c.auto &&
    (c.auto_policy !== c.policy ||
      !db.cfg.recurring ||
      !m ||
      m.provider !== db.cfg.payment ||
      m.shop !== shopId(db) ||
      c.auto_amount !== amount)
  ) {
    stopRenewal(db, c, 'system', 'Способ оплаты или условия изменились')
    notify(
      db,
      c.id,
      'Нужно подтвердить условия',
      'Автопродление отключено. Следующая оплата вручную.',
      'billing',
      true,
    )
    return
  }
  if (remaining > 0) {
    if (remaining <= 3 * day) {
      if (c.auto)
        reminder(
          'auto',
          'Предстоит автопродление',
          'Плановое списание ' +
            total +
            ' — ' +
            date(c.paid_until) +
            ' (' +
            time +
            '). Отключите в разделе подписки до этой даты.',
        )
      else
        reminder(
          'month',
          'Срок подписки заканчивается',
          'Доступ до ' +
            date(c.paid_until) +
            ' (' +
            time +
            '). Продлите месяц вручную за ' +
            total +
            '.',
        )
    }
    return
  }
  if (!c.auto) {
    if (c.grace_until <= db.now)
      reminder(
        'expired',
        'Новые заявки приостановлены',
        'Оплаченный период закончился. Сайт и сохранённые проекты остаются доступны. Возобновить приём можно в разделе подписки.',
      )
    return
  }
  const pending = unsettled(db, c)
  if (pending) {
    if (pending.type === 'renewal' && db.now - pending.created > minute)
      failedRenewal(db, c, 'Платёж ещё на сверке', pending)
    return
  }
  const notified = db.one(
    `SELECT 1 FROM renewal_notices n JOIN jobs j ON j.id=n.mail
    WHERE n.company=? AND period_end=? AND generation=? AND n.kind='auto' AND j.state='done' AND j.done<=?`,
    c.id,
    c.paid_until,
    c.auth_generation,
    c.paid_until - day,
  )
  const user = db.user(
    db.value<string>("SELECT user_id FROM members WHERE company=? AND role='owner'", c.id),
  )
  if (!notified || !user.email_ok || !user.phone_key || remaining < -day || !amount) {
    const reason = 'Нет своевременного уведомления или подтверждения. Списание пропущено.'
    stopRenewal(db, c, 'system', reason)
    failedRenewal(db, c, reason)
    return
  }
  const request = db.hash('renew:' + c.id, String(c.paid_until)).slice(0, 32)
  createPayment(
    db,
    c,
    user,
    {
      request,
      provider: 'online',
      auto: false,
      autoConsent: false,
      amount,
      policy: c.policy,
      accept: true,
    },
    true,
  )
}

export async function billingCycle(db: DB, client?: Gateway) {
  db.tx(() => {
    const late = db.all<Payment>(
      "SELECT * FROM payments WHERE state='pending' AND provider='bank' AND expires<=?",
      db.now,
    )
    for (const p of late) cancel(db, p, 'Срок счёта истёк. Проверьте поступление перед повтором.')
    const list = db.all<{ id: string }>(
      `SELECT id FROM companies WHERE deleted IS NULL AND blocked=0 AND paid_once=1 AND paid_until<=?
      AND (auto=1 OR paid_until>? OR grace_until>?)`,
      db.now + 3 * day,
      db.now - 7 * day,
      db.now - day,
    )
    for (const row of list) schedule(db, db.company(row.id))
  })
  // No network access inside SQLite transactions. Pending receipts also need verification.
  for (const table of ['payments', 'refunds', 'bindings'] as const) {
    const candidates = db.all<{ id: string }>(
      `SELECT id FROM ${table}
      WHERE lease<=? AND next_check<=?
      ${table === 'payments' ? "AND provider<>'bank'" : ''}
      AND (state IN ('creating','pending') ${table === 'bindings' ? '' : "OR (state='succeeded' AND receipt='pending' AND confirmed>?)"})
      ORDER BY next_check LIMIT 20`,
      db.now,
      db.now,
      ...(table === 'bindings' ? [] : [db.now - 7 * day]),
    )
    for (let i = 0; i < candidates.length; i += 4)
      await Promise.all(candidates.slice(i, i + 4).map((r) => sync(db, table, r.id, { client })))
  }
}
