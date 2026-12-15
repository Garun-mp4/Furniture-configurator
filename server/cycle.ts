import { DB } from './db'
import { runJobs } from './jobs'
import { processAsset } from './assetWorker'
import { domainCycle } from './domains'
import { billingCycle } from './renewals'
import { minute } from './config'
import { maintenance } from './retention'
import { archiveCycle } from './archive'

export async function cycle(db: DB, max = 100) {
  maintenance(db)
  await billingCycle(db)
  await domainCycle(db)
  await runJobs(db, undefined, max)
  for (let i = 0; i < max && (await processAsset(db)); i++) {
    /* drain bounded media batch */
  }
  await archiveCycle(db)
}

export function startWorkers(db: DB) {
  const handles: ReturnType<typeof setInterval>[] = []
  const promises = new Set<Promise<void>>()
  function start(name: string, work: () => Promise<unknown>, period: number) {
    let active = false
    const run = () => {
      if (active) return
      active = true
      const started = db.now
      const current = work()
        .then(() => {
          db.metric('', name, db.now - started)
        })
        .catch(() => {
          db.metric('', name, db.now - started, true)
          if (
            !db.one(
              'SELECT 1 FROM notices WHERE company IS NULL AND body=? AND created>?',
              name,
              db.now - 30 * minute,
            )
          )
            db.notice(null, 'Проверить фоновую обработку', name, 'ops')
          console.error('Ошибка фоновой обработки', name)
        })
        .finally(() => {
          active = false
          promises.delete(current)
        })
      promises.add(current)
    }
    run()
    handles.push(setInterval(run, period))
  }
  start('codes', () => runJobs(db, undefined, 20, 'codes'), 500)
  start('messages', () => runJobs(db, undefined, 20, 'regular'), 1000)
  start('media', () => processAsset(db), 1500)
  start('domains', () => domainCycle(db), minute)
  start('billing', () => billingCycle(db), 15000)
  start('retention', async () => maintenance(db), minute)
  if (db.cfg.automaticBackup) start('archive', () => archiveCycle(db), minute)
  return async () => {
    for (const t of handles) clearInterval(t)
    await Promise.allSettled([...promises])
  }
}
