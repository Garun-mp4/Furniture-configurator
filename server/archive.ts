import { backup, DatabaseSync } from 'node:sqlite'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import {
  appendFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  closeSync,
  fsyncSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { day, hour, minute, token, uid, type Config } from './config'
import { DB, ensure, Failure } from './db'

const magic = Buffer.from('FORMA001')
const headerSize = magic.length + 8 + 12
const tagSize = 16
const options = { mode: 0o600, flag: 'wx' }
const vaultDir = (dir: string) => mkdirSync(dir, { recursive: true, mode: 0o700 })
export function backupKey(cfg: Config, create = false) {
  if (cfg.backupKey) return cfg.backupKey
  const path = join(cfg.dir, 'backup.key')
  ensure(cfg.local, 'Укажите отдельный FORMA_BACKUP_KEY.')
  if (create && !existsSync(path)) writeFileSync(path, token(), options)
  ensure(existsSync(path), 'Нет локального ключа резервирования.')
  const secret = Buffer.from(readFileSync(path, 'utf8').trim(), 'base64url')
  ensure(secret.length === 32 && !secret.equals(cfg.key), 'Недопустимый ключ резервирования')
  return secret
}
function synced(path: string) {
  const fd = openSync(path, 'r+')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}
function cleanup(file: string) {
  try {
    unlinkSync(file)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
}
export function integrity(db: DatabaseSync) {
  ensure(
    db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok',
    'Проверка целостности базы не пройдена',
  )
  ensure(!db.prepare('PRAGMA foreign_key_check').get(), 'Нарушена связь записей в базе')
}
export function identity(db: DB) {
  return db.one<{ instance: string; branch: string }>('SELECT instance,branch FROM vault WHERE id=1')!
}
function keyPrefix(db: DB) {
  const { instance, branch } = identity(db)
  return instance + '-' + branch
}
export function journalName(db: DB) {
  return keyPrefix(db) + '.forma-journal'
}
// An authenticated sidecar allows deletions newer than a restored snapshot to be re-applied.
// It contains opaque identifiers, never contact contents or credentials.
export function exportJournal(db: DB, dir = db.cfg.backups) {
  ensure(dir, 'Задайте каталог для журнала')
  vaultDir(dir)
  const { instance, branch } = identity(db)
  const rows = db.all('SELECT seq,kind,company,subject,created FROM redactions ORDER BY seq')
  const through = db.now
  const data = db.seal({ through, instance, branch, rows }, 'recovery:' + instance + ':' + branch)
  const file = join(dir, journalName(db))
  const partial = file + '.' + uid() + '.tmp'
  try {
    writeFileSync(partial, data, options)
    synced(partial)
    renameSync(partial, file)
  } finally {
    cleanup(partial)
  }
  return { file, through, count: rows.length }
}
export function refreshJournal(db: DB) {
  if (
    !db.cfg.backups ||
    !db.one("SELECT 1 FROM backup_history WHERE status='ready'") ||
    db.one('SELECT 1 FROM recovery_guard')
  )
    return
  try {
    db.tx(() => exportJournal(db))
  } catch {
    const title = 'Не обновлён журнал удалений'
    if (
      !db.one(
        'SELECT 1 FROM notices WHERE company IS NULL AND title=? AND created>?',
        title,
        db.now - 10 * minute,
      )
    )
      db.notice(null, title, 'Проверьте хранилище и запустите redactions до восстановления.', 'ops')
    throw new Failure(title)
  }
}
export async function makeBackup(db: DB, dir = db.cfg.backups) {
  ensure(dir, 'Задайте FORMA_BACKUP_DIR')
  vaultDir(dir)
  const started = db.now,
    key = backupKey(db.cfg, true),
    id = uid()
  const file = join(dir, keyPrefix(db) + '-' + id + '.forma-vault')
  const partial = file + '.tmp'
  // Only the protected data volume contains a transient unencrypted copy.
  const snapshot = join(db.cfg.dir, 'snapshot-' + id + '.sqlite')
  db.tx(() => {
    ensure(
      !db.one("SELECT 1 FROM backup_history WHERE status='running' AND created>?", db.now - 2 * hour),
      'Резервирование уже выполняется.',
      409,
    )
    db.run("UPDATE backup_history SET status='failed' WHERE status='running'")
    db.run("INSERT INTO backup_history(id,created,status) VALUES(?,?,'running')", id, started)
  })
  try {
    writeFileSync(snapshot, '', options)
    await backup(db.sql, snapshot, { rate: 256 })
    const copy = new DatabaseSync(snapshot, { readOnly: true })
    try {
      integrity(copy)
    } finally {
      copy.close()
    }
    const iv = randomBytes(12),
      stamp = Buffer.alloc(8)
    stamp.writeBigUInt64BE(BigInt(started))
    const header = Buffer.concat([magic, stamp, iv])
    const enc = createCipheriv('aes-256-gcm', key, iv)
    enc.setAAD(header)
    writeFileSync(partial, header, options)
    await pipeline(createReadStream(snapshot), enc, createWriteStream(partial, { flags: 'a' }))
    appendFileSync(partial, enc.getAuthTag())
    synced(partial)
    const journal = db.tx(() => exportJournal(db, dir))
    renameSync(partial, file)
    const bytes = statSync(file).size
    db.run(
      "UPDATE backup_history SET finished=?,bytes=?,status='ready',journal=? WHERE id=?",
      db.now,
      bytes,
      journal.through,
      id,
    )
    db.audit(null, 'system', 'backup.ready', id, 'Согласованный снимок базы и файлов', { bytes })
    return { file, bytes, created: started, journal: journal.file }
  } catch (e) {
    db.run("UPDATE backup_history SET status='failed',finished=? WHERE id=?", db.now, id)
    db.notice(
      null,
      'Не удалось создать резервную копию',
      'Проверьте свободное место, права доступа и целостность тома.',
      'ops',
    )
    throw e
  } finally {
    for (const f of [snapshot, snapshot + '-wal', snapshot + '-shm', snapshot + '-journal', partial])
      cleanup(f)
  }
}
export async function readBackup(cfg: Config, file: string, output: string) {
  const size = statSync(file).size
  ensure(size > headerSize + tagSize, 'Неполная резервная копия')
  const key = backupKey(cfg),
    header = Buffer.alloc(headerSize),
    tag = Buffer.alloc(tagSize)
  const fd = openSync(file, 'r')
  try {
    ensure(
      readSync(fd, header, 0, headerSize, 0) === headerSize &&
        header.subarray(0, magic.length).equals(magic),
      'Неизвестный формат резервной копии',
    )
    ensure(readSync(fd, tag, 0, tagSize, size - tagSize) === tagSize, 'Неполная копия')
  } finally {
    closeSync(fd)
  }
  const dec = createDecipheriv('aes-256-gcm', key, header.subarray(-12))
  dec.setAAD(header)
  dec.setAuthTag(tag)
  writeFileSync(output, '', options)
  try {
    await pipeline(
      createReadStream(file, { start: headerSize, end: size - tagSize - 1 }),
      dec,
      createWriteStream(output, { flags: 'a' }),
    )
  } catch {
    cleanup(output)
    throw new Failure('Подпись копии неверна. Проверьте ключ и целостность файла.')
  }
  return Number(header.readBigUInt64BE(magic.length))
}

export async function archiveCycle(db: DB) {
  if (!db.cfg.automaticBackup) return
  const last = db.value("SELECT max(created) FROM backup_history WHERE status='ready'") || 0
  const attempt = db.value('SELECT max(created) FROM backup_history') || 0
  if (last + db.cfg.backupHours * hour <= db.now && attempt + 10 * minute <= db.now) await makeBackup(db)
  else db.tx(() => exportJournal(db))
  // Only rotate snapshots created by this branch. External archives have their own retention policy.
  const expired = db.all(
    "SELECT id FROM backup_history WHERE status='ready' AND created<? AND id<>(SELECT id FROM backup_history WHERE status='ready' ORDER BY created DESC LIMIT 1)",
    db.now - db.cfg.backupDays * day,
  )
  for (const row of expired) {
    ensure(/^[0-9a-f]{32}$/.test(row.id), 'Ошибка идентификатора копии')
    cleanup(join(db.cfg.backups, keyPrefix(db) + '-' + row.id + '.forma-vault'))
    db.run("UPDATE backup_history SET status='expired' WHERE id=?", row.id)
  }
}
