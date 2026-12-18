import assert from 'node:assert/strict'
import test from 'node:test'
import { platform, secret } from './platform-fixture'
import { provision } from '../server/identity'
import { day, minute, token } from '../server/config'
import { starter } from '../src/platform/schema'
import { catalog, normalize, resizeSections } from '../src/core/catalog'
import { checkProduct, checkItem, productItem } from '../src/platform/products'

test('Новые секции соблюдают ограничения фабрики даже при ручном вводе', () => {
  const p = {
    ...starter(),
    status: 'available' as const,
    sections: 1,
    maxSections: 3,
    rod: false,
    drawers: 0,
    shelves: 1,
  }
  const item = productItem(p, {})
  const next = normalize(resizeSections(item, 7, p))
  assert.equal(next.sections.length, 3)
  assert(next.sections.every((s) => !s.rod && !s.drawers && s.shelves.length <= 1))
  checkItem(next, p, {})
})

test('Восстановление одинаково обрабатывает ошибки и повторные запросы для обоих адресов', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.register(9, false)
  const b = f.client()
  const replies = []
  for (const email of [a.email, 'unknown@example.test']) {
    const { id, wait } = await b.call('reset/request', { email })
    const cooldown = await b.call('reset/request', { email }, 429)
    const code = email === a.email && (await f.code(id)) === '000000' ? '000001' : '000000'
    const error = await b.call('reset/finish', { id, email, password: secret, code }, 410)
    replies.push({ wait, cooldown, error })
  }
  assert.deepEqual(replies[0], replies[1])
  assert.equal(f.db.value("SELECT count(*) FROM challenges WHERE purpose='reset'"), 1)
})

test('Все 16 исходных конструкций доступны независимо от артикула фабрики', () => {
  for (const key of Object.keys(catalog))
    checkProduct({ ...starter(key), price: 17500, status: 'available', sku: 'A-1' }, {})
})

test('Черновик, проверка обоих каналов, безопасный предпросмотр, изоляция, откат', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1, false)
  const cmd = a.path + '/site'
  const publish = { action: 'publish', revision: 2 }
  await a.call(cmd, publish, 422)
  const preview = await a.call(cmd, { ...publish, action: 'preview' })
  const key = preview.url.split('#')[1]
  assert.equal((await a.call('preview', { key })).accepting, false)
  await a.call(a.shop + '/site', undefined, 404)
  await a.call('team/logout', {})
  await a.call(a.path, undefined, 401)
  await a.call('login', { email: a.email, password: secret })
  assert.equal((await a.call(a.path)).draft.products[0].sku, 'M-01')
  await a.verify()
  const { id } = await a.call(cmd, publish)
  const b = await f.company(2)
  const site = await a.site(),
    other = await b.site()
  assert.equal(site.products[0].sku, other.products[0].sku)
  assert.notEqual(site.products[0].base, other.products[0].base)
  assert(!('tariff' in site) && !('notify' in site) && !('cost' in site.products[0]))
  await a.call(b.path, undefined, 403)
  await b.call(a.path + '/draft', { draft: a.draft, revision: 2 }, 403, {}, 'PUT')
  await b.call(a.shop + '/site', undefined, 404, { host: b.slug + '.127.0.0.1:3080' })
  await b.call('team', undefined, 404, { host: 'unknown.example' })
  await a.call(a.shop + '/quote', { project: await b.project() }, 422)
  a.draft.products[0].price = 9123
  const edit = { revision: 2, draft: a.draft }
  await a.call(a.path + '/draft', edit, 200, {}, 'PUT')
  await a.call(a.path + '/draft', edit, 409, {}, 'PUT')
  assert.equal((await a.site()).products[0].base, 13500)
  await a.call(cmd, { ...publish, revision: 3 })
  assert.equal((await a.site()).products[0].base, 9123)
  await a.call(cmd, { action: 'rollback', source: id, revision: 3 })
  assert.equal((await a.site()).products[0].base, 13500)
  await a.call(a.path + '/revoke', { id: preview.id })
  await a.call('preview', { key }, 410)
})

test('Только приватный оператор, повтор TOTP отклонён, восстановление отзывает сессии', async (t) => {
  const f = await platform()
  t.after(f.close)
  const root = await f.owner()
  const business = await f.company(4)
  await business.call('control/logout', {}, 401)
  await root.call('team', undefined, 401)
  await root.call('control/login', root.login(), 401)
  await assert.rejects(provision(f.db, 'another@example.test', secret))
  await root.renew()
  await provision(f.db, 'another@example.test', secret, root.setup.recovery)
  await root.call('control/logout', {}, 401)
  await assert.rejects(provision(f.db, 'another@example.test', secret, root.setup.recovery))
})

test('Приглашение привязано к проверенному адресу, отзывается и не даёт повысить права', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(3)
  const b = await f.register(5)
  const invite = () => a.call(a.path + '/invite', { email: b.email, role: 'manager' })
  const first = await invite()
  await a.call(a.path + '/members', { ...first, action: 'revoke' })
  await b.call('team/join', first, 410)
  const second = await invite()
  await a.call('team/join', second, 410)
  await b.call('team/join', second)
  await b.call('team/join', second, 410)
  assert.equal((await b.call(a.path)).draft, undefined)
  await b.call(a.path + '/site', { action: 'publish', revision: 2 }, 403)
  await a.call(a.path + '/members', { id: a.owner, action: 'remove' }, 400)
  await a.call(a.path + '/members', { id: b.id, action: 'transfer', password: secret })
  await a.call(a.path + '/invite', { email: b.email, role: 'owner' }, 403)
  await b.call(a.path + '/members', { id: a.owner, action: 'remove' })
  await a.call(a.path, undefined, 403)
})

test('Восстановление пароля инвалидирует старые сессии, повторы кода и поддельный источник', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.register(8)
  const b = f.client()
  await b.call('login', { email: a.email, password: secret }, 403, { origin: 'https://foreign.example' })
  await b.call('login', { email: a.email, password: secret })
  f.tick()
  const { id } = await b.call('reset/request', { email: a.email })
  const data = { id, email: a.email, password: token(), code: await f.code(id) }
  await b.call('reset/finish', data)
  await b.call('reset/finish', data, 410)
  await a.call('team', undefined, 401)
  await b.call('team', undefined, 401)
  await b.call('login', data)
})
