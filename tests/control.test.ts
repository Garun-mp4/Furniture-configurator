import test from 'node:test'
import assert from 'node:assert/strict'
import { platform } from './platform-fixture'
import { saleReady } from './requests'
import { minute } from '../server/config'
import { csv } from '../src/platform/reportUtils'

test('Единственный оператор, повторная проверка, маскирование и ограниченный по времени просмотр', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    op = await f.owner()
  const tel = '+79259991071'
  const buyer = f.client()
  const { number } = await buyer.call(a.shop + '/submit', await saleReady(f, a, tel))
  f.tick()
  await buyer.call(b.shop + '/submit', await saleReady(f, b, tel))
  const path = 'control/company/' + a.id,
    other = 'control/company/' + b.id
  for (const key of ['control', path, 'control/evidence', 'control/ops', 'control/disputes']) {
    await a.call(key, undefined, 401)
    const result = await op.call(key)
    assert(!JSON.stringify(result).includes(tel))
  }
  assert.equal((await op.call(path)).leads[0].id, number)
  const payload = {
    company: a.id,
    scope: 'contacts',
    purpose: 'Запрос компании',
    reason: 'Задача 12',
    basis: 'Поручение заказчика',
    minutes: 1,
    confirm: true,
  }
  await op.call('control/support', payload, 428)
  await op.renew()
  await op.call('control/support', { ...payload, basis: '' }, 422)
  await op.call('control/support', payload)
  assert.equal((await op.call(path)).leads[0].contact, tel)
  assert.notEqual((await op.call(other)).leads[0].contact, tel)
  assert((await a.call(a.path)).notices.some((n: { title: string }) => n.title.includes('поддержки')))
  f.tick()
  assert.notEqual((await op.call(path)).leads[0].contact, tel)
  assert.equal(f.db.value("SELECT count(*) FROM audit WHERE action='support.view'"), 1)
  assert.throws(() => f.db.run("DELETE FROM audit WHERE action='support.view'"))
  assert.throws(() => f.db.run("UPDATE audit SET reason='' WHERE action='support.view'"))
  await op.call('control/note', { company: a.id, body: 'Только владелец', due: f.db.now })
  assert.equal((await op.call('control')).due[0].body, 'Только владелец')
  assert(!JSON.stringify(await a.call(a.path)).includes('Только владелец'))
  assert(!JSON.stringify(await op.call(other)).includes('Только владелец'))
  assert(!JSON.stringify(await op.call('control/ops')).includes(tel))
})

test('Управление тарифом и доступом сохраняет прошлые версии, требует причины и свежей проверки', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    op = await f.owner()
  const manage = (action: string, value = 0, expected = 200) =>
    op.call(
      'control/manage',
      { company: a.id, reason: 'Согласовано', action, value, confirm: true },
      expected,
    )
  await manage('pause', 0, 428)
  await op.renew()
  await op.call('control/manage', { company: a.id, action: 'block', reason: '', confirm: true }, 422)
  await manage('pause')
  assert(!(await a.site()).accepting)
  await manage('resume')
  assert((await a.site()).accepting)
  await manage('block')
  await a.call(a.shop + '/site', undefined, 404)
  await manage('unblock')
  assert((await a.site()).accepting)
  await manage('bonus', 1)
  const { id } = await op.call('control/policy', {
    policy: { ...f.db.terms(), quota: 5, price: 1_200_000 },
    reason: 'Новые условия',
    confirm: true,
  })
  assert.equal((await a.call(a.path)).access.remaining, 4)
  assert.equal((await a.call(a.path)).policy.price, 790000)
  await manage('policy', id)
  const before = await a.call(a.path)
  assert.equal(before.access.remaining, 4)
  assert.equal(before.proposed.id, id)
  await a.call(a.path + '/policy', { version: id, amount: 1, accept: true, confirm: true }, 409)
  await a.call(a.path + '/policy', { version: id, amount: 1_200_000, accept: true, confirm: true })
  assert.equal((await a.call(a.path)).proposed, null)
  assert.equal((await a.call(a.path)).access.remaining, 6)
  await manage('extend', 2)
  assert.equal((await op.call('control')).mrr, 0)
  assert.equal((await op.call('control')).converted, 0)
  f.tick(5 * minute)
  await manage('block', 0, 428)
  await op.renew()
  await manage('unpublish')
  await a.call(a.shop + '/site', undefined, 404)
})

test('Экспорт не выполняет формулы при открытии', () => {
  const text = csv([['+79251234567', '=3+3', ' @SUM(a)', '-2', ' ＝cmd', 'с кавычкой "']])
  for (const bad of ['+79251234567', '=3+3', ' @SUM(a)', '-2', ' ＝cmd'])
    assert(text.includes("'" + bad))
  assert(text.includes('""'))
})
