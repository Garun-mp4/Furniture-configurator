import test from 'node:test'
import assert from 'node:assert/strict'
import { platform } from './platform-fixture'
import { day, hour } from '../server/config'
import {
  certificateAllowed,
  domainCycle,
  inspectDomain,
  normalizeDomain,
  primaryUrl,
  tenantForHost,
  type Probes,
} from '../server/domains'
import { snippet, storefrontLinks } from '../src/platform/widget'
import { saleReady } from './requests'

test('Домен требует подтверждение и HTTPS. Два бизнеса, конкурирующая заявка, отвязка, перенос и общий счётчик', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2)
  const host = 'mebel.example.org'
  const first = a.path + '/domains',
    second = b.path + '/domains'
  const add = await a.call(first, { action: 'add', host })
  const secondRequest = await b.call(second, { action: 'add', host })
  assert.notEqual(add.domains[0].challenge, secondRequest.domains[0].challenge)
  for (const raw of [
    '127.0.0.1',
    'empty',
    'site/abc',
    'http://test.ru',
    'test.ru@localhost',
    'foo.test:443',
    '-name.test',
    '*.example.test',
  ])
    assert.throws(() => normalizeDomain(raw))
  assert.equal(normalizeDomain('МЕБЕЛЬ.РФ.'), 'xn--90ahbyb4h.xn--p1ai')
  const buyer = f.client()
  await a.call(first, { action: 'main', host }, 409)
  await buyer.call(a.shop + '/site', undefined, 404, { host })
  let txt = '',
    ssl = 0
  const probes: Probes = {
    resolve: async (h, target, proof) => {
      assert.equal(host, h)
      if (proof !== txt) throw Error('TXT')
      return '192.0.2.1'
    },
    certificate: async () => ssl,
  }
  await inspectDomain(f.db, a.id, host, probes)
  assert((await a.call(first)).domains[0].error)
  txt = add.domains[0].challenge
  await inspectDomain(f.db, a.id, host, probes)
  const r = (await a.call(first)).domains[0]
  assert(r.verified && !r.tls)
  f.db.cfg.local = false
  assert(certificateAllowed(f.db, host))
  assert(!certificateAllowed(f.db, 'unknown.example.org'))
  f.db.cfg.local = true
  await buyer.call(a.shop + '/site', undefined, 404, { host })
  ssl = f.db.now + day
  await inspectDomain(f.db, a.id, host, probes)
  await a.call(first, { action: 'main', host })
  assert.equal(primaryUrl(f.db, f.db.company(a.id)), 'https://' + host)
  assert.equal((await buyer.call(a.shop + '/site', undefined, 200, { host })).company, a.id)
  await buyer.call(b.shop + '/site', undefined, 404, { host })
  await a.call(a.path, undefined, 404, { host })
  await buyer.call(a.shop + '/submit', await saleReady(f, a, '+79250006677'), 200, { host })
  f.tick()
  await buyer.call(a.shop + '/submit', await saleReady(f, a, '+79250006677'), 200, {
    host: a.slug + '.' + f.db.cfg.url.hostname,
  })
  assert.equal((await a.call(a.path)).access.remaining, 2)
  txt = secondRequest.domains[0].challenge
  await inspectDomain(f.db, b.id, host, probes)
  assert.equal(tenantForHost(f.db, host), a.id)
  await a.call(first, { action: 'detach', host })
  await buyer.call(a.shop + '/site', undefined, 404, { host })
  await inspectDomain(f.db, b.id, host, probes)
  assert.equal(tenantForHost(f.db, host), b.id)
  assert.equal(f.db.company(b.id).review, 'pending')
  await buyer.call(a.shop + '/site', undefined, 404, { host })
  f.tick(7 * hour)
  ssl = f.db.now + 60 * day
  await domainCycle(f.db, probes)
  assert.equal((await b.call(second)).domains[0].tls, ssl)
  txt = ''
  f.tick(7 * hour)
  await domainCycle(f.db, probes)
  assert(!tenantForHost(f.db, host))
  assert(!certificateAllowed(f.db, host))
})

test('Адрес встраивания берётся из публикации. Проверка подключений, код кнопки и запасной переход', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  const origin = 'https://interior.example.org'
  const guest = f.client()
  a.draft.embeds = [origin]
  await a.call(a.path + '/draft', { draft: a.draft, revision: 2 }, 200, {}, 'PUT')
  await guest.call(a.shop + '/connected', { origin }, 403)
  await a.call(a.path + '/site', { revision: 3, action: 'publish' })
  await guest.call(a.shop + '/connected', { origin: origin + '.test' }, 403)
  await guest.call(a.shop + '/connected', { origin })
  assert.equal((await a.call(a.path + '/domains')).checks[0].origin, origin)
  const links = storefrontLinks('https://mebel.example.org', 'ABC', '', 'manager', '')
  assert.equal(links.direct, 'https://mebel.example.org/edit?item=ABC&via=manager')
  const code = snippet(links, 'Кнопка <пример>', 'Тест "ООО"')
  assert(!code.button.includes('<пример>'))
  assert(
    code.frame.includes('allowfullscreen') &&
      code.frame.includes('noopener') &&
      code.frame.includes('widget.js'),
  )
})
