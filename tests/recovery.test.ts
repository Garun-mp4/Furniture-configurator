import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { resolve, join, dirname, basename } from 'node:path'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  rmSync,
  existsSync,
  lstatSync,
} from 'node:fs'
import { DB } from '../server/db'
import { day, token, uid } from '../server/config'
import { activate, inspectCopy, restore, resolveReview } from '../server/recovery'
import { archiveCycle, exportJournal, makeBackup } from '../server/archive'
import { platform, secret } from './platform-fixture'
import { saleReady } from './requests'
import { makeModel, readyProduct, publishDraft, table } from './media-fixture'
import { access } from '../server/access'
import { server } from '../server/http'

function temp(t: TestContext) {
  const root = resolve('artifacts')
  mkdirSync(root, { recursive: true })
  const dir = mkdtempSync(join(root, 'backup-test-'))
  t.after(() => {
    const target = resolve(dir)
    assert.equal(dirname(target), root)
    assert.match(basename(target), /^backup-test-[a-zA-Z0-9]{6}$/)
    assert(!lstatSync(target).isSymbolicLink())
    // On Windows a recently closed SQLite file may still be pending removal.
    rmSync(target, { recursive: true, maxRetries: 6, retryDelay: 120 })
  })
  return (...parts: string[]) => join(dir, ...parts)
}
test('Две фабрики, стол GLB, три зачёта, оплата и удаление. Восстановление и обычный перезапуск не смешивают данные и не возвращают доступ', async (t) => {
  const dir = temp(t)
  const f = await platform(dir('live', 'forma.sqlite')),
    db = f.db
  const cfg = db.cfg
  try {
    const a = await f.company(1),
      b = await f.company(2),
      clerk = await f.register(3),
      other = await f.register(4)
    await f.owner()
    await clerk.call(
      'team/join',
      await a.call(a.path + '/invite', { email: clerk.email, role: 'manager' }),
    )
    const invite = await a.call(a.path + '/invite', { email: other.email, role: 'editor' })
    const model = await makeModel(f, a)
    a.draft.products.unshift(readyProduct(model))
    await publishDraft(a, 2)
    const leads: string[] = []
    for (const phone of ['+79251237891', '+79251237892', '+79251237893']) {
      const r = await f.client().call(a.shop + '/submit', await saleReady(f, a, phone))
      leads.push(r.number)
    }
    f.tick()
    const previous = await f.client().call(b.shop + '/submit', await saleReady(f, b, '+79251237891'))
    const bill = a.path + '/billing'
    const p = await a.call(bill + '/pay', {
      request: uid(),
      amount: 790000,
      policy: 1,
      provider: 'online',
      auto: true,
      autoConsent: true,
      accept: true,
    })
    await a.call(bill + '/local', { id: p.id, success: true })
    const end = db.company(a.id).paid_until
    assert.equal(db.company(a.id).auto, 1)
    const link = await a.call(a.path + '/site', { action: 'preview', revision: 3 })
    const snapshot = await makeBackup(db)
    const bytes = readFileSync(snapshot.file)
    assert(
      !bytes.includes(Buffer.from('SQLite format')) &&
        !bytes.includes(a.email) &&
        !bytes.includes(table),
    )
    assert(!readFileSync(snapshot.journal, 'utf8').includes(leads[0]))
    f.tick()
    await a.call(a.path + '/privacy/erase-lead', {
      lead: leads[0],
      password: secret,
      confirm: true,
      basis: 'request',
    })
    await a.call(a.path + '/members', { action: 'remove', id: clerk.id })
    await a.call(a.path + '/members', { action: 'revoke', id: invite.id })
    const recoveryStart = performance.now()
    const restored = await restore(cfg, snapshot.file, dir('copy'))
    const target = { ...cfg, dir: dir('copy'), file: restored.file }
    assert.equal(restored.projects, 3)
    assert.equal(restored.companies, 2)
    assert.equal(restored.usage, 4)
    assert.equal(restored.payments, 1)
    assert.equal(restored.files, 1)
    assert.equal(restored.reapplied, 2)
    assert.throws(() => new DB(target), /изолирована/)
    const isolated = new DB(target, true)
    try {
      assert.equal(inspectCopy(isolated).pending, 0)
      for (const name of [
        'sessions',
        'jobs',
        'links',
        'support',
        'challenges',
        'bindings',
        'invites',
        'domains',
        'operator',
      ])
        assert.equal(isolated.value('SELECT count(*) FROM ' + name), 0)
      assert.equal(isolated.value('SELECT contact FROM leads WHERE id=?', leads[0]), null)
      assert.equal(isolated.value('SELECT count(*) FROM members WHERE user_id=?', clerk.id), 0)
      assert.equal(isolated.company(a.id).auto, 0)
      assert.equal(isolated.company(a.id).paid_until, end)
      assert.deepEqual(
        Buffer.from(
          isolated.value<Uint8Array>('SELECT source FROM assets WHERE company=? AND id=?', a.id, model),
        ),
        table,
      )
      assert.throws(() => activate(isolated, uid()))
      activate(isolated, restored.marker)
    } finally {
      isolated.close()
    }
    const restart = new DB(target)
    console.log('Restore and activation ms', Math.round(performance.now() - recoveryStart))
    const app = await server(restart)
    try {
      assert.equal(access(restart, restart.company(a.id)).used, 3)
      assert.equal(access(restart, restart.company(b.id)).used, 1)
      assert.equal(
        restart.value("SELECT amount FROM payments WHERE company=? AND state='succeeded'", a.id),
        790000,
      )
      assert.equal(
        restart.value('SELECT count(*) FROM projects WHERE company=? AND lead=?', b.id, previous.number),
        1,
      )
      const store = await app.inject({
        url: '/api/' + a.shop + '/site',
        headers: { host: cfg.url.host },
      })
      assert.equal(store.statusCode, 200)
      assert.equal(store.json().products[0].asset, model)
      const image = await app.inject({
        url: '/api/' + a.shop + '/media/' + model + '/web',
        headers: { host: cfg.url.host },
      })
      assert(image.rawPayload.subarray(0, 4).equals(Buffer.from('glTF')))
      const wrong = await app.inject({
        url: '/api/' + b.shop + '/media/' + model + '/web',
        headers: { host: cfg.url.host },
      })
      assert.equal(wrong.statusCode, 404)
      const revoked = await app.inject({
        method: 'POST',
        url: '/api/preview',
        headers: { host: cfg.url.host, 'x-forma': '1' },
        payload: { key: link.url.split('#')[1] },
      })
      assert.equal(revoked.statusCode, 410)
    } finally {
      await app.close()
      restart.close()
    }
    // Restoring elsewhere must not alter billing or rights in the source installation.
    assert.equal(db.company(a.id).auto, 1)
    const original = new DB(cfg)
    try {
      assert.equal(access(original, original.company(a.id)).used, 3)
      assert.equal(original.company(a.id).paid_until, end)
      assert.equal(original.value('SELECT count(*) FROM payments'), 1)
    } finally {
      original.close()
    }
  } finally {
    await f.close()
  }
})
test('Защита снимка и журнала, отказ от перезаписи, обработка отзыва прав и удалённой компании', async (t) => {
  const dir = temp(t)
  const f = await platform(dir('live', 'forma.sqlite')),
    db = f.db
  try {
    const a = await f.company(1),
      b = await f.company(2)
    const file = await makeBackup(db)
    await assert.rejects(restore(db.cfg, file.file, dir('live')), /новый каталог/)
    await assert.rejects(
      restore({ ...db.cfg, backupKey: Buffer.from(token(), 'base64url') }, file.file, dir('wrong')),
      /ключ/,
    )
    const invalid = readFileSync(file.file)
    invalid[555] ^= 8
    writeFileSync(dir('invalid'), invalid)
    await assert.rejects(restore(db.cfg, dir('invalid'), dir('corrupted'), file.journal), /ключ/)
    assert.equal(readdirSync(dir('corrupted')).length, 0)
    await assert.rejects(restore({ ...db.cfg, mode: 'development' }, file.file, dir('foreign')), /среда/)
    writeFileSync(dir('wrong-journal'), token())
    await assert.rejects(restore(db.cfg, file.file, dir('bad-log'), dir('wrong-journal')))
    assert.equal(existsSync(dir('bad-log', 'forma.sqlite')), false)
    f.tick()
    const email = 'update@example.test'
    const c = await b.call('team/code', { purpose: 'email', password: secret, address: email })
    await b.call('team/confirm', {
      purpose: 'email',
      address: email,
      id: c.id,
      code: await f.code(c.id),
    })
    const request = { slug: a.slug, password: secret }
    const { id } = await a.call(a.path + '/privacy/code', request)
    await a.call(a.path + '/privacy/delete', { ...request, id, code: await f.code(id), confirm: true })
    db.tx(() => exportJournal(db))
    const copy = await restore(db.cfg, file.file, dir('closed'))
    const held = new DB({ ...db.cfg, file: copy.file }, true)
    try {
      assert.throws(() => held.company(a.id))
      assert.throws(() => activate(held, copy.marker))
      assert.equal(held.value('SELECT count(*) FROM assets WHERE company=?', a.id), 0)
      assert.equal(copy.review[0].kind, 'profile')
      resolveReview(held, copy.review[0].id, email)
      assert.equal(held.user(b.owner).email, email)
      assert.equal(held.user(b.owner).phone, null)
      activate(held, copy.marker)
    } finally {
      held.close()
    }
  } finally {
    await f.close()
  }
})
test('Период создания копий, ротация только своих файлов и контроль срока журнала', async (t) => {
  const dir = temp(t)
  const f = await platform(dir('live', 'forma.sqlite')),
    db = f.db
  try {
    Object.assign(db.cfg, { automaticBackup: true, backupDays: 1 })
    await archiveCycle(db)
    const first = readdirSync(db.cfg.backups).filter((x) => x.endsWith('.forma-vault'))
    assert.equal(first.length, 1)
    writeFileSync(join(db.cfg.backups, 'foreign.forma-vault'), 'untouched')
    await archiveCycle(db)
    assert.equal(db.value('SELECT count(*) FROM backup_history'), 1)
    f.tick(2 * day)
    await archiveCycle(db)
    assert.equal(db.value("SELECT count(*) FROM backup_history WHERE status='expired'"), 1)
    assert(!existsSync(join(db.cfg.backups, first[0])))
    assert.equal(readFileSync(join(db.cfg.backups, 'foreign.forma-vault'), 'utf8'), 'untouched')
  } finally {
    await f.close()
  }
})
