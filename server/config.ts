import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { dirname, isAbsolute, relative, resolve, join, sep } from 'node:path'
import { z } from 'zod'
import { loadEnvFile } from 'node:process'

export const day = 86400_000
export const hour = 3600_000
export const minute = 60_000
export const token = () => randomBytes(32).toString('base64url')
export const uid = () => randomBytes(16).toString('hex')
export const policySchema = z.object({
  price: z.int().min(100).max(100_000_000).nullable(),
  quota: z.int().min(1).max(100),
  disputeHours: z.int().min(1).max(720),
  graceDays: z.int().min(0).max(30),
  storageMb: z.int().min(1).max(4096),
  modelsPerDay: z.int().min(1).max(1000),
  smsPerDay: z.int().min(1).max(20000),
  otpMinutes: z.int().min(2).max(15),
  attempts: z.int().min(2).max(10),
  retentionDays: z.int().min(7).max(3650),
  terms: z.string().trim().min(2).max(12000),
  privacy: z.string().trim().max(30000).default(''),
  consent: z.string().trim().max(20000).default(''),
  name: z.string().trim().min(1).max(80),
  features: z.string().trim().min(1).max(1500),
})
export type Terms = z.infer<typeof policySchema>
export function initialPolicy(local: boolean): Terms {
  return {
    price: local ? 790000 : null,
    quota: 3,
    disputeHours: 48,
    graceDays: 3,
    storageMb: 100,
    modelsPerDay: 10,
    smsPerDay: 100,
    otpMinutes: 5,
    attempts: 5,
    retentionDays: 365,
    terms: local ? 'Тестовая среда. Без реальных платежей.' : 'Ожидается настройка условий владельцем.',
    privacy: local ? 'Локальная проверка. Вводите только вымышленные контакты.' : '',
    consent: local ? 'Согласие для проверки формы. Сообщения остаются в локальном ящике.' : '',
    name: 'Forma · месяц',
    features: 'Сайт, редактор, каталог и кабинет. Приём проектов без пробного лимита.',
  }
}

// Resolve existing parents too, so a link into a served directory cannot expose a key or database.
function physical(path: string): string {
  if (existsSync(path)) return realpathSync.native(path)
  const parent = dirname(path)
  if (parent === path) return path
  return resolve(physical(parent), relative(parent, path))
}
export function privateDir(path: string) {
  const dir = resolve(path)
  for (const name of ['public', 'dist']) {
    const sub = relative(physical(resolve(name)), physical(dir))
    if (!isAbsolute(sub) && sub !== '..' && !sub.startsWith('..' + sep))
      throw Error('Закрытые данные нельзя хранить в public или dist')
  }
  return dir
}
export function config(env: NodeJS.ProcessEnv = process.env) {
  if (env === process.env && existsSync('.env')) loadEnvFile('.env')
  const mode = z
    .enum(['development', 'test', 'staging', 'production'])
    .parse(env.FORMA_ENV ?? (env.NODE_ENV === 'production' ? 'production' : 'development'))
  const local = mode === 'development' || mode === 'test'
  if (env.NODE_ENV === 'production' && mode !== 'production')
    throw Error('NODE_ENV требует FORMA_ENV=production')
  const url = new URL(env.FORMA_URL || 'http://127.0.0.1:3080')
  if (
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    !['http:', 'https:'].includes(url.protocol)
  )
    throw Error('Укажите origin в FORMA_URL')
  if (local && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    throw Error('Локальные адаптеры работают только на loopback')
  if (!local && (url.protocol !== 'https:' || !env.FORMA_DATA || !env.FORMA_KEY))
    throw Error('Нужны HTTPS, FORMA_DATA и FORMA_KEY')
  const directory = privateDir(env.FORMA_DATA || '.forma/' + mode)
  const backups = env.FORMA_BACKUP_DIR
    ? privateDir(env.FORMA_BACKUP_DIR)
    : local
      ? join(directory, 'backups')
      : ''
  if (backups && physical(backups) === physical(directory))
    throw Error('Резервные копии требуют отдельного каталога')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const keyFile = join(directory, 'local.key')
  if (local && !env.FORMA_KEY && !existsSync(keyFile))
    writeFileSync(keyFile, token(), { mode: 0o600, flag: 'wx' })
  const key = env.FORMA_KEY || readFileSync(keyFile, 'utf8').trim()
  if (!/^[A-Za-z0-9_-]{43}$/.test(key) || new Set(key).size < 12)
    throw Error('Нужен случайный ключ из 32 байтов base64url')
  const payment = z
    .enum(['local', 'disabled', 'test', 'live'])
    .parse(env.YOOKASSA_MODE || (local ? 'local' : 'disabled'))
  if (
    (payment === 'local' && !local) ||
    (payment === 'test' && mode === 'production') ||
    (payment === 'live' && (mode !== 'production' || env.PAYMENTS_LIVE_APPROVED !== 'yes'))
  )
    throw Error('Недопустимый режим оплаты')
  if ((payment === 'test' || payment === 'live') && (!env.YOOKASSA_SHOP || !env.YOOKASSA_KEY))
    throw Error('Не настроен магазин ЮKassa')
  if (payment === 'live' && !['external', 'provider'].includes(env.RECEIPTS || ''))
    throw Error('Не согласованы настройки чеков')
  if (payment === 'live' && /^test_/i.test(env.YOOKASSA_KEY || ''))
    throw Error('Тестовый ключ в рабочей среде')
  if (payment === 'test' && /^live_/i.test(env.YOOKASSA_KEY || ''))
    throw Error('Рабочий ключ в тестовой среде')
  if (
    payment === 'live' &&
    env.RECEIPTS === 'provider' &&
    (!env.YOOKASSA_VAT || !env.YOOKASSA_PAYMENT_MODE || !env.YOOKASSA_SUBJECT)
  )
    throw Error('Не настроены параметры чека')
  const dnsTarget = (env.FORMA_CNAME || url.hostname).toLowerCase()
  if (!/^[a-z0-9.-]+$/.test(dnsTarget)) throw Error('Проверьте FORMA_CNAME')
  const backupKey = env.FORMA_BACKUP_KEY
  if (
    backupKey &&
    (!/^[A-Za-z0-9_-]{43}$/.test(backupKey) ||
      new Set(backupKey).size < 12 ||
      Buffer.from(backupKey, 'base64url').equals(Buffer.from(key, 'base64url')))
  )
    throw Error('Укажите отдельный случайный ключ резервных копий')
  if (!local && !!backupKey !== !!env.FORMA_BACKUP_DIR)
    throw Error('Для резервирования нужны FORMA_BACKUP_DIR и FORMA_BACKUP_KEY')
  return {
    backups,
    backupKey: backupKey ? Buffer.from(backupKey, 'base64url') : undefined,
    backupHours: z.coerce
      .number()
      .int()
      .min(1)
      .max(24)
      .parse(env.FORMA_BACKUP_HOURS || 6),
    backupDays: z.coerce
      .number()
      .int()
      .min(1)
      .max(30)
      .parse(env.FORMA_BACKUP_DAYS || 14),
    automaticBackup: !!env.FORMA_BACKUP_DIR,
    ffmpeg: env.FORMA_FFMPEG,
    ffprobe: env.FORMA_FFPROBE,
    local,
    mode,
    dir: directory,
    file: join(directory, 'forma.sqlite'),
    key: Buffer.from(key, 'base64url'),
    url,
    port: z.coerce
      .number()
      .int()
      .min(1)
      .max(65535)
      .parse(env.PORT || url.port || 3080),
    host: local ? '127.0.0.1' : env.HOST || '127.0.0.1',
    dnsTarget,
    certPort: env.FORMA_CERT_PORT
      ? z.coerce.number().int().min(1024).max(65535).parse(env.FORMA_CERT_PORT)
      : 0,
    trustProxy: local ? false : env.TRUST_PROXY || false,
    sms: local ? '' : env.SMS_RU_KEY,
    from: env.MAIL_FROM,
    smtp: local ? '' : env.SMTP_URL,
    telegram: local ? '' : env.TELEGRAM_TOKEN,
    smsCap: z.coerce
      .number()
      .int()
      .min(0)
      .max(1000000)
      .parse(env.SMS_DAILY_CAP ?? 500),
    recordYears: z.coerce
      .number()
      .int()
      .min(5)
      .max(30)
      .parse(env.FORMA_RECORD_YEARS || 6),
    payment,
    shop: env.YOOKASSA_SHOP,
    shopSecret: env.YOOKASSA_KEY,
    recurring: payment === 'local' || env.YOOKASSA_RECURRING === 'yes',
    receipt: z.enum(['external', 'provider']).optional().parse(env.RECEIPTS),
    vat: z.coerce.number().int().min(1).max(15).optional().parse(env.YOOKASSA_VAT),
    tax: z.coerce.number().int().min(1).max(6).optional().parse(env.YOOKASSA_TAX),
    receiptMode: z
      .enum(['full_payment', 'full_prepayment', 'partial_prepayment', 'advance'])
      .optional()
      .parse(env.YOOKASSA_PAYMENT_MODE),
    receiptSubject: z
      .enum(['service', 'intellectual_activity', 'payment', 'another'])
      .optional()
      .parse(env.YOOKASSA_SUBJECT),
    bank: env.BANK_DETAILS || '',
    now: () => Date.now(),
  }
}
export type Config = ReturnType<typeof config>
