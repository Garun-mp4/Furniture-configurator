import test from 'node:test'
import assert from 'node:assert/strict'
import { DB } from '../server/db'
import { config, token } from '../server/config'
import { doctor } from '../server/doctor'
import { localInbox } from '../server/jobs'
import { platform } from './platform-fixture'
import { saleReady } from './requests'

test('Две фабрики, две версии условий, два менеджера, один артикул и один покупатель', async (t) => {
  const f = await platform()
  t.after(f.close)
  const op = await f.owner()
  const a = await f.company(1)
  const alice = await f.register(3)
  const bob = await f.register(4)
  await op.renew()
  await op.call('control/policy', {
    confirm: true,
    policy: { ...f.db.terms(), price: 1250000, storageMb: 200 },
    reason: 'Новый тариф для следующих регистраций',
  })
  const b = await f.company(2)
  const first = await a.site(),
    second = await b.site()
  assert.equal(first.products[0].sku, second.products[0].sku)
  assert.notEqual(first.products[0].template, second.products[0].template)
  assert.notEqual(first.zones[0].id, second.zones[0].id)
  assert.deepEqual([first.products[0].base, second.products[0].base], [13500, 27000])
  await alice.call(
    'team/join',
    await a.call(a.path + '/invite', { email: alice.email, role: 'manager' }),
  )
  await bob.call('team/join', await b.call(b.path + '/invite', { email: bob.email, role: 'manager' }))
  const phone = '+79251112211'
  const firstLead = await f.client().call(a.shop + '/submit', await saleReady(f, a, phone))
  f.tick() // The same phone must wait a minute between verification messages, even across stores.
  const secondLead = await f.client().call(b.shop + '/submit', await saleReady(f, b, phone))
  for (const [staff, shop, other, price, current, foreign] of [
    [alice, a, b, 790000, firstLead, secondLead],
    [bob, b, a, 1250000, secondLead, firstLead],
  ] as const) {
    const view = await staff.call(shop.path)
    assert.equal(view.policy.price, price)
    assert.equal(view.role, 'manager')
    assert.equal(view.draft, undefined)
    assert.deepEqual(
      (await staff.call(shop.path + '/leads')).map((l: { id: string }) => l.id),
      [current.number],
    )
    await staff.call(other.path, undefined, 403)
    await staff.call(other.path + '/leads', undefined, 403)
    await staff.call(shop.path + '/leads/' + foreign.number, undefined, 404)
    await staff.call('control', undefined, 401)
    await staff.call('control/company/' + shop.id, undefined, 401)
  }
  assert.equal(f.db.value('SELECT sum(delta) FROM quota'), 2)
})

test('Стенд запускается с закрытыми каналами и без тестового тарифа, проверка не выдаёт секреты', (t) => {
  const env = {
    FORMA_ENV: 'staging',
    FORMA_URL: 'https://stage.example.test',
    FORMA_KEY: token(),
    FORMA_DATA: 'artifacts/unittest',
  }
  const db = new DB({ ...config(env), file: ':memory:' })
  t.after(() => db.close())
  assert.equal(db.terms().price, null)
  assert.throws(() => localInbox(db))
  const report = doctor(db, 'artifacts/unittest/empty')
  assert.equal(report.payment, 'disabled')
  assert.equal(report.localInbox, false)
  assert(report.checks.some((c) => c.name === 'Согласованность БД' && c.ok))
  for (const name of [
    'Сборка',
    'Владелец',
    'Тариф и документы',
    'Почтовый канал',
    'SMS.RU',
    'Видео',
    'Автоматическое резервирование',
  ])
    assert(
      report.checks.some((c) => c.name === name && !c.ok),
      name,
    )
  assert(!JSON.stringify(report).includes(env.FORMA_KEY))
  for (const payment of ['test', 'local', 'live'])
    assert.throws(() => config({ ...env, FORMA_ENV: 'production', YOOKASSA_MODE: payment }))
  assert.throws(() => config({ ...env, FORMA_DATA: 'public/secret' }), /public/)
  assert.throws(() => config({ ...env, FORMA_BACKUP_DIR: 'dist/assets/backup' }), /dist/)
  assert.throws(() =>
    config({ ...env, FORMA_BACKUP_DIR: 'artifacts/vault', FORMA_BACKUP_KEY: env.FORMA_KEY }),
  )
  assert.throws(() => config({ ...env, NODE_ENV: 'production' }))
})
