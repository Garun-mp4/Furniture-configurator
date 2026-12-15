import { readFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { lookup } from './accounting'
import { config, token, uid } from './config'
import { DB, ensure, Failure } from './db'
import { provision } from './identity'
import { localInbox, runJobs } from './jobs'
import { makeBackup, exportJournal } from './archive'
import { inspectCopy, restore, activate, resolveReview } from './recovery'
import { doctor } from './doctor'
import { maintenance } from './retention'

async function main() {
  const action = process.argv[2]
  if (action === 'key') {
    process.stdout.write(token() + '\n')
    return
  }
  const cfg = config()
  if (action === 'restore') {
    const [source, destination, journal] = process.argv.slice(3)
    ensure(
      source && destination,
      'Укажите файл .forma-vault, новый каталог и при необходимости файл .forma-journal',
    )
    console.log(await restore(cfg, source, destination, journal))
    return
  }
  const offline = ['inspect-copy', 'resolve-copy', 'activate-copy'].includes(action)
  const db = new DB(cfg, offline)
  try {
    if (action === 'doctor') {
      const d = doctor(db)
      console.log('Forma · ' + d.mode + ' · миграций ' + d.migrations + ' · режим платежей ' + d.payment)
      console.log(
        'Только локальные проверки. Внешние подключения и юридические условия требуют проверки.',
      )
      if (d.localInbox) console.log('Локальные SMS и письма доступны командой inbox.')
      for (const row of d.checks) console.log(row.ok ? 'OK' : 'Проверить', row.name, row.action)
      if (!d.checks.every((r) => r.ok)) process.exitCode = 2
      return
    }
    if (action === 'backup') {
      console.log(await makeBackup(db))
      return
    }
    if (action === 'redactions') {
      console.log(db.tx(() => exportJournal(db)))
      return
    }
    if (action === 'cleanup') {
      console.log(maintenance(db, true))
      return
    }
    if (action === 'inspect-copy') {
      console.log(inspectCopy(db))
      return
    }
    if (action === 'resolve-copy') {
      const value = process.env.FORMA_VERIFIED_VALUE
      ensure(
        process.argv[3] && value,
        'Проверьте личность вне сервиса. Укажите номер проверки и FORMA_VERIFIED_VALUE.',
      )
      resolveReview(db, process.argv[3], value)
      console.log(inspectCopy(db))
      return
    }
    if (action === 'activate-copy') {
      ensure(
        process.argv[3] && process.env.FORMA_RECOVERY_REVIEWED === 'yes',
        'Сверьте журнал, права и поступления. Укажите номер из inspect-copy и FORMA_RECOVERY_REVIEWED=yes.',
      )
      activate(db, process.argv[3])
      console.log('Изоляция снята. Создайте владельца через owner до запуска.')
      return
    }
    if (action === 'hold') {
      const [company, until, reference] = process.argv.slice(3)
      const expires = Date.parse(until)
      ensure(
        company && expires > db.now && reference && /^[\w-]{3,80}$/.test(reference),
        'Нужны компания, дата окончания в ISO и внутренний номер основания',
      )
      db.ledgerCompany(company)
      db.tx(() => {
        db.run(
          'INSERT INTO legal_holds VALUES(?,?,?,?) ON CONFLICT(company) DO UPDATE SET expires=max(expires,excluded.expires),reason=excluded.reason',
          company,
          db.now,
          expires,
          reference,
        )
        db.audit(
          company,
          'console',
          'ledger.hold',
          reference,
          'Продлено обязательное хранение документов',
          { expires },
        )
      })
      console.log('Установлен срок хранения для финансового архива')
      return
    }
    if (action === 'document') {
      const [, , , company, payment, kind, file] = process.argv
      ensure(
        company && payment && file && ['receipt', 'act', 'contract', 'invoice'].includes(kind),
        'Укажите ID компании, платежа, вид документа и путь к PDF',
      )
      const row = lookup(db, payment, company)
      db.company(company)
      ensure(row.confirmed || kind === 'invoice' || kind === 'contract', 'Оплата ещё не подтверждена')
      const stat = statSync(file)
      ensure(stat.isFile() && stat.size <= 10 * 1024 * 1024, 'Нужен PDF размером не более 10 МБ')
      const body = readFileSync(file)
      ensure(
        body.subarray(0, 5).toString() === '%PDF-' && body.subarray(-2048).includes('%%EOF'),
        'Нужен сформированный PDF',
      )
      const id = uid()
      db.tx(() => {
        db.run(
          'INSERT INTO financial_documents VALUES(?,?,?,?,?,?,?)',
          id,
          company,
          payment,
          kind,
          basename(file).slice(0, 120),
          body,
          db.now,
        )
        db.audit(company, 'console', 'document.add', id, 'Приложен документ продавца', { kind, payment })
        db.notice(
          company,
          'Добавлен документ',
          'Откройте платёж № ' + payment.slice(0, 8),
          'billing',
          true,
        )
      })
      console.log('Документ добавлен', id)
      return
    }
    if (action === 'migrate') {
      console.log('Миграции применены. Проверка целостности', db.value('PRAGMA integrity_check'))
      return
    }
    if (action === 'inbox') {
      ensure(cfg.local, 'Ящик доступен только локально')
      await runJobs(db)
      for (const row of localInbox(db))
        console.log(row.type, row.address || '', row.title, row.code || row.body)
      return
    }
    if (action === 'owner' || action === 'recover') {
      const email = process.env.FORMA_OWNER_EMAIL,
        password = process.env.FORMA_OWNER_PASSWORD
      const recovery = action === 'recover' ? process.env.FORMA_RECOVERY : undefined
      ensure(
        email && password && (action === 'owner' || recovery),
        'Укажите FORMA_OWNER_EMAIL и FORMA_OWNER_PASSWORD. Для восстановления нужен FORMA_RECOVERY.',
      )
      const result = await provision(db, email, password, recovery)
      console.log(
        'Сохраните в менеджере паролей. Одноразовый вывод для настройки TOTP.\n' +
          result.uri +
          '\nКлюч восстановления\n' +
          result.recovery,
      )
      return
    }
    throw new Failure(
      'Команды · key, migrate, doctor, inbox, owner, recover, document, cleanup, hold, backup, redactions, restore, inspect-copy, resolve-copy, activate-copy',
    )
  } finally {
    db.close()
  }
}
main().catch((e) => {
  console.error(e instanceof Failure ? e.message : 'Проверьте конфигурацию и параметры команды')
  process.exitCode = 1
})
