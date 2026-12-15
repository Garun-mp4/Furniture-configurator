import test from 'node:test'
import assert from 'node:assert/strict'
import { period } from '../src/platform/period'
import { platform } from './platform-fixture'
import { saleReady } from './requests'

test('Период включает последнюю миллисекунду дня компании, в том числе при смене времени', () => {
  const day = '2028-03-26'
  const { first, last } = period(day, day, 'Asia/Vladivostok')
  assert.equal(first, Date.parse('2028-03-25T14:00:00Z'))
  assert.equal(last, Date.parse('2028-03-26T13:59:59.999Z'))
  const berlin = period(day, day, 'Europe/Berlin')
  assert.equal(berlin.last - berlin.first + 1, 23 * 3600000)
  assert(period('2028-03-13', '2028-03-06', 'Europe/Moscow').error)
  assert(period('2028-02-31', '', 'Europe/Moscow').error)
})

test('Одинаковые границы заявок и аналитики, отказ при обратном диапазоне', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  await f.client().call(a.shop + '/submit', await saleReady(f, a, '+79114441116'))
  const time = f.db.now
  for (const path of ['/leads', '/report']) {
    await a.call(a.path + path + '?from=2&to=1', undefined, 400)
    for (const [from, to, count] of [
      [time, time, 1],
      [time - 1, time - 1, 0],
      [time + 1, time + 1, 0],
    ]) {
      const result = await a.call(a.path + path + '?from=' + from + '&to=' + to)
      assert.equal(path === '/leads' ? result.length : result.contacts, count)
    }
  }
})
