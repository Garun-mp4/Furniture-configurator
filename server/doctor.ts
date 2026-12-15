import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { resolve, isAbsolute } from 'node:path'
import { DB } from './db'
import { smsCeiling } from './budget'
import { hour } from './config'
import { integrity, journalName } from './archive'

function binary(path?: string) {
  if (!path || !isAbsolute(path)) return false
  try {
    accessSync(path, constants.X_OK)
    return statSync(path).isFile()
  } catch {
    return false
  }
}

// Local inspection only. Never echo connection strings, paths, credentials, contacts or identity records.
export function doctor(db: DB, root = resolve('dist')) {
  const { cfg } = db
  integrity(db.sql)
  const policy = db.terms()
  const check = (name: string, ok: boolean, action: string) => ({ name, ok, action: ok ? '' : action })
  const ready = db.value("SELECT max(finished) FROM backup_history WHERE status='ready'") || 0
  const files = [
    'app.html',
    'index.html',
    'configurator/index.html',
    'widget.js',
    'artist.txt',
    'forma-table.glb',
  ]
  const checks = [
    check(
      'Сборка',
      files.every((file) => existsSync(resolve(root, file))),
      'Выполните npm run build из корня проекта',
    ),
    check(
      'Владелец',
      !!db.one('SELECT id FROM operator'),
      'Создайте оператора через приватную команду owner',
    ),
    check(
      'Тариф и документы',
      !!(policy.price && policy.terms && policy.privacy && policy.consent),
      'Опубликуйте проверенную версию в разделе «Тарифы»',
    ),
    check(
      'Доступные попытки SMS',
      db.usage('sms:all').count < smsCeiling(db),
      'Проверьте аварийный предел и расход за 24 часа',
    ),
    check('Согласованность БД', true, ''),
    check(
      'Очередь сообщений',
      !db.one(
        "SELECT 1 FROM jobs WHERE state='failed' OR (state IN ('running','queued') AND due<?)",
        db.now - 60000,
      ),
      'Откройте «Эксплуатация» и проверьте ошибки и очередь',
    ),
    check(
      'Сверка',
      !db.one(
        "SELECT 1 FROM payments WHERE state='review' OR review IS NOT NULL UNION ALL SELECT 1 FROM refunds WHERE state='review'",
      ),
      'Проверьте операции в разделе «Финансы»',
    ),
  ]
  if (!cfg.local) {
    const smtp = cfg.smtp && URL.canParse(cfg.smtp) ? new URL(cfg.smtp) : null
    checks.push(
      check(
        'Почтовый канал',
        !!(cfg.from && smtp && smtp.hostname && ['smtps:', 'smtp:'].includes(smtp.protocol)),
        'Укажите SMTP_URL и MAIL_FROM',
      ),
      check('SMS.RU', !!cfg.sms, 'Укажите SMS_RU_KEY'),
      check(
        'Способ оплаты',
        cfg.payment === 'test' || cfg.payment === 'live' || !!cfg.bank,
        'Проверьте режим магазина или реквизиты продавца',
      ),
      check(
        'Видео',
        binary(cfg.ffmpeg) && binary(cfg.ffprobe),
        'Нужны исполняемые FORMA_FFMPEG и FORMA_FFPROBE',
      ),
      check(
        'Автоматическое резервирование',
        cfg.automaticBackup && !!cfg.backupKey,
        'Задайте отдельный каталог и ключ резервных копий',
      ),
      check(
        'Свежий снимок и журнал',
        !!ready &&
          ready + (cfg.backupHours + 1) * hour > db.now &&
          existsSync(resolve(cfg.backups, journalName(db))),
        'Проверьте запись и восстановление снимка и журнала удалений',
      ),
    )
  }
  return {
    mode: cfg.mode,
    payment: cfg.payment,
    localInbox: cfg.local,
    migrations: db.value('SELECT count(*) FROM migrations'),
    checks,
  }
}
