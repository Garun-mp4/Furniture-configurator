import assert from 'node:assert/strict'
import { platform } from './platform-fixture'
import { day } from '../server/config'

const f = await platform()
try {
  const shop = await f.company(1)
  const days = 120
  const sessions = 50
  const kinds = ['visit', 'editor', 'add', 'quote']
  f.db.run(
    `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i+1<?)
 INSERT INTO events(company,kind,created,session,project,source,device,product,variant,reason)
 SELECT ?,k.value,?-CAST(i/? AS INTEGER)*?,i,i,'direct','mobile','','configurator',''
 FROM n,json_each(?) k`,
    days * sessions,
    shop.id,
    f.db.now,
    sessions,
    day,
    JSON.stringify(kinds),
  )
  for (let i = 0; i < 3; i++) {
    const start = performance.now()
    const report = await shop.call(shop.path + '/report')
    console.log(
      Math.round(performance.now() - start),
      'ms',
      report.dates.length,
      'days',
      report.sessions,
      'sessions',
    )
    assert.equal(report.dates.length, days)
    assert.equal(report.sessions, days * sessions)
    assert.equal(report.projects, days * sessions)
    for (const d of report.dates) {
      assert.equal(d.sessions, sessions)
      for (const kind of kinds) assert.equal(d.totals[kind], sessions)
    }
  }
} finally {
  await f.close()
}
