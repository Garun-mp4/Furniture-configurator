import assert from 'node:assert/strict'
import { platform } from './platform-fixture'
import { saleDraft } from './requests'
import { upload, testPhoto } from './media-fixture'
import { processAsset } from '../server/assetWorker'
import { runJobs, localInbox } from '../server/jobs'
import { uid } from '../server/config'

const f = await platform()
const timings = new Map<string, number[]>()
async function measure<T>(op: string, fn: () => Promise<T>) {
  const start = performance.now()
  try {
    return await fn()
  } finally {
    const values = timings.get(op) ?? []
    values.push(performance.now() - start)
    timings.set(op, values)
  }
}
try {
  const shops: import('./requests').Shop[] = []
  for (let i = 1; i <= 4; i++) shops.push(await f.company(i))
  const photo = await testPhoto()
  const ids = new Set<string>()
  let peak = 0
  f.db.run(
    `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i+1<6000)
 INSERT INTO events(company,kind,created,session,project,source,device,product,variant,reason)
 SELECT ?,k.value,?,i,i,'direct','mobile','','configurator',''
 FROM n,json_each(?) k`,
    shops[0].id,
    f.db.now,
    JSON.stringify(['visit', 'editor', 'add', 'quote']),
  )
  for (let i = 0; i < 10; i++) {
    const a = shops[Math.floor(i / 3)]
    const buyer = f.client()
    const d = await saleDraft(a, '+7900555000' + i)
    const [ticket] = await Promise.all([
      measure('code', () => buyer.call(a.shop + '/request-code', d)),
      ...Array.from({ length: 5 }, () =>
        measure('quote', () => buyer.call(a.shop + '/quote', { project: d.project })),
      ),
      measure('media', async () => {
        const { id } = await upload(a, 'photo.jpg', photo)
        await processAsset(f.db)
        assert.equal(f.db.value('SELECT state FROM assets WHERE id=?', id), 'ready')
      }),
      measure('report', async () => {
        const report = await shops[0].call(shops[0].path + '/report')
        assert.equal(report.totals.visit, 6000)
      }),
    ])
    const { proof } = await buyer.call(a.shop + '/verify', {
      phone: d.phone,
      id: ticket.id,
      code: await f.code(ticket.id),
    })
    const data = { ...d, proof, request: uid(), send: true }
    const receipt: { number: string; project: string } = await measure('submit', () =>
      buyer.call(a.shop + '/submit', data),
    )
    assert.deepEqual(await buyer.call(a.shop + '/submit', data), receipt)
    ids.add(receipt.number)
    const card = await a.call(a.path + '/leads/' + receipt.number)
    assert.equal(card.projects.length, 1)
    assert.equal(card.projects[0].id, receipt.project)
    peak = Math.max(peak, f.db.value("SELECT count(*) FROM jobs WHERE state='queued'"))
    await runJobs(f.db)
    assert.equal(
      localInbox(f.db).filter(
        (m) =>
          m.type === 'mail' &&
          m.title === 'Новый проект' &&
          m.body?.includes('#ref-' + receipt.number.slice(0, 8)),
      ).length,
      1,
    )
    if (i % 3 === 2) await buyer.call(a.shop + '/request-code', await saleDraft(a, '+79005559999'), 423)
    f.tick()
  }
  assert.equal(ids.size, 10)
  for (const table of ['submissions', 'leads', 'projects', 'quota'])
    assert.equal(f.db.value('SELECT count(*) FROM ' + table), 10)
  const pending = f.db.value("SELECT count(*) FROM jobs WHERE state IN ('queued','running','failed')")
  assert.equal(pending, 0)
  console.log({ peak, pending, deliveries: ids.size, errors: 0 })
  for (const [op, values] of timings) {
    values.sort((a, b) => a - b)
    const pct = (q: number) => Math.round(values[Math.ceil(values.length * q) - 1])
    console.log(op, { n: values.length, p50: pct(0.5), p95: pct(0.95) })
  }
} finally {
  await f.close()
}
