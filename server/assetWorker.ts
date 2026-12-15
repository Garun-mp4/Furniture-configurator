import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { limits, MiB, type Calibration } from '../src/platform/calibration'
import { DB, decode, json, ensure } from './db'
import { uid } from './config'
import { access } from './access'
import type { Kind, Prepared, Reply, Work } from './assetTypes'
export type Task = {
  id: string
  company: string
  worker: string
  kind: Kind
  attempts: number
  source: Uint8Array
  adjustment: string | null
}
export type Processor = (w: Work, progress: (n: number) => boolean) => Promise<Prepared>

export const subprocess: Processor = (work, progress) =>
  new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(new URL('./assetChild.ts', import.meta.url)), [], {
      execArgv: ['--import', 'tsx', '--max-old-space-size=320', '--no-warnings'],
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: {
        SystemRoot: process.env.SystemRoot,
        TEMP: work.dir,
        TMP: work.dir,
        TMPDIR: work.dir,
        UV_THREADPOOL_SIZE: '2',
      },
    })
    let done = false
    const timer = setTimeout(
      () => fail('Обработка заняла больше 60 секунд. Упростите файл и повторите.'),
      limits.timeout,
    )
    function fail(reason: string) {
      if (done) return
      done = true
      clearTimeout(timer)
      child.kill('SIGKILL')
      reject(Error(reason))
    }
    child.on('error', () => fail('Не удалось запустить обработку. Повторите позже.'))
    child.on('exit', () => fail('Остановлена ресурсоёмкая обработка. Попробуйте уменьшить файл.'))
    child.on('message', (r: Reply) => {
      if (done) return
      if ('progress' in r) {
        if (!progress(r.progress)) fail('Обработка отменена')
      } else if ('error' in r) fail(r.error)
      else {
        done = true
        clearTimeout(timer)
        resolve(r.result)
      }
    })
    child.send(work)
  })

export function assetUsage(db: DB, company: string, exclude = '') {
  return db.value(
    'SELECT coalesce(sum(bytes),0) FROM assets WHERE company=? AND id<>?',
    company,
    exclude,
  )
}
function claim(db: DB) {
  return db.tx(() => {
    const key = uid()
    // One claim at a time even with a second worker or a maintenance command.
    if (db.one("SELECT 1 FROM assets WHERE state='working' AND lease>?", db.now)) return
    const candidates = db.all(
      `SELECT a.id,a.company FROM assets a JOIN companies c ON a.company=c.id WHERE c.deleted IS NULL AND c.blocked=0 AND
      (state='queued' OR (state='working' AND lease<=?)) ORDER BY a.created,a.id`,
      db.now,
    )
    const allowed = new Map<string, boolean>()
    const id = candidates.find((r) => {
      if (!allowed.has(r.company)) allowed.set(r.company, access(db, db.company(r.company)).upload)
      return allowed.get(r.company)
    })?.id
    if (!id) return
    const task = db.one<Task>(
      `UPDATE assets SET state='working',worker=?,lease=?,progress=4,attempts=attempts+1 WHERE id=?
      RETURNING id,company,kind,worker,attempts,source,adjustment`,
      key,
      db.now + limits.timeout + 15000,
      id,
    )
    if (task)
      db.metric(
        task.company,
        'delay:asset.' + task.kind,
        Math.max(0, db.now - db.value('SELECT queued FROM assets WHERE id=?', id)),
      )
    return task
  })
}
export async function processAsset(db: DB, processor: Processor = subprocess) {
  const task = claim(db)
  if (!task) return false
  const start = db.now
  const { id, company, worker, kind, adjustment } = task
  try {
    ensure(task.attempts <= 3, 'Несколько сбоев обработки подряд. Загрузите файл заново.')
    const w: Work = {
      source: Buffer.from(task.source),
      kind,
      local: db.cfg.local,
      dir: db.cfg.dir,
      ffprobe: db.cfg.ffprobe,
      ffmpeg: db.cfg.ffmpeg,
      calibration: adjustment ? decode<Calibration>(adjustment) : undefined,
    }
    const result = await processor(
      w,
      (n) =>
        !!db.run(
          "UPDATE assets SET progress=? WHERE id=? AND worker=? AND state='working'",
          n,
          id,
          worker,
        ).changes,
    )
    db.tx(() => {
      if (!db.one("SELECT 1 FROM assets WHERE id=? AND worker=? AND state='working'", id, worker)) return
      const { web, poster, plan, thumb, meta } = result
      const bytes = task.source.length + web.length + poster.length + thumb.length + (plan?.length || 0)
      const c = db.company(company)
      if (!access(db, c).upload) {
        db.run(
          "UPDATE assets SET state='queued',worker=NULL,lease=0,progress=0,attempts=attempts-1,queued=? WHERE id=?",
          db.now,
          id,
        )
        return
      }
      ensure(
        bytes + assetUsage(db, company, id) <= db.terms(c.policy).storageMb * MiB,
        'Недостаточно места для веб-версии. Освободите место или уменьшите размер файла.',
      )
      db.run(
        `UPDATE assets SET state='ready',bytes=?,web=?,poster=?,thumb=?,plan=?,meta=?,progress=100,confirmed=?,
        worker=NULL,lease=0,error=NULL,adjustment=NULL,attempts=0 WHERE id=? AND worker=?`,
        bytes,
        web,
        poster,
        thumb,
        plan || null,
        json(meta),
        kind !== 'glb' || adjustment ? db.now : null,
        id,
        worker,
      )
      db.audit(company, 'system', adjustment ? 'asset.confirm' : 'asset.ready', id, 'Подготовлен файл', {
        bytes,
        kind,
      })
      db.metric(company, 'asset.' + kind, db.now - start)
    })
  } catch (e) {
    db.tx(() => {
      const details = e instanceof Error ? e.message.slice(0, 250) : 'Ошибка обработки'
      if (
        !db.run(
          `UPDATE assets SET state=CASE WHEN web IS NOT NULL THEN 'ready' ELSE 'failed' END,
        lease=0,error=?,progress=0,worker=NULL,adjustment=NULL WHERE id=? AND worker=?`,
          details,
          id,
          worker,
        ).changes
      )
        return
      db.metric(company, 'asset.' + kind, db.now - start, true)
      db.notice(company, 'Не удалось подготовить файл', details, 'media')
      db.notice(null, 'Ошибка обработки ' + kind, company + ' · ' + id, 'ops')
    })
  }
  return true
}
