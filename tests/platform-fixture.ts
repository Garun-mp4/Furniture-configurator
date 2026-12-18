import assert from 'node:assert/strict'
import { DB, decode, type Company } from '../server/db'
import { config, day, minute, token } from '../server/config'
import { server } from '../server/http'
import { runJobs, localInbox } from '../server/jobs'
import { starter, zones, type Draft, type Showroom } from '../src/platform/schema'
import { productItem, roomWith } from '../src/platform/products'
import { provision } from '../server/identity'
import { URI, TOTP } from 'otpauth'
import { resolve, dirname } from 'node:path'

export const secret = token()
export async function platform(file = ':memory:', url?: string) {
  let time = Date.UTC(2028, 0, 31, 9)
  const cfg = config({
    FORMA_ENV: 'test',
    FORMA_URL: url,
    FORMA_KEY: token(),
    FORMA_DATA: file === ':memory:' ? resolve('artifacts', 'unittest') : dirname(file),
  })
  const db = new DB({ ...cfg, now: () => time, file })
  const app = await server(db)
  const tick = (ms = minute + 1) => (time += ms)
  function client() {
    let cookie = ''
    async function call(
      path: string,
      body?: object,
      status = 200,
      extra: Record<string, string> = {},
      method?: 'GET' | 'POST' | 'PUT',
    ): Promise<any> {
      // Owner fixtures explicitly review successful publications. Refusal tests use
      // the original payload, including stale, missing and forged approvals.
      if (
        path.endsWith('/site') &&
        status === 200 &&
        body &&
        'action' in body &&
        body.action === 'publish' &&
        !('confirmations' in body)
      ) {
        const rows: { key: string }[] = await call(path, { ...body, action: 'review' })
        body = { ...body, confirmations: rows.map((r) => r.key) }
      }
      const res = await app.inject({
        method: method ?? (body ? 'POST' : 'GET'),
        url: '/api/' + path,
        headers: { host: cfg.url.host, 'x-forma': '1', cookie, ...extra },
        payload: body,
      })
      assert.equal(res.statusCode, status, path + ' ' + res.body.slice(0, 200))
      if (res.cookies.length) cookie = res.cookies.map((c) => c.name + '=' + c.value).join('; ')
      return res.json()
    }
    return {
      call,
      get cookie() {
        return cookie
      },
    }
  }
  async function code(id: string) {
    await runJobs(db)
    const result = localInbox(db).find((msg) => msg.challenge === id)?.code
    assert(result)
    return result
  }
  async function register(n: number, confirm = true) {
    const who = client()
    const email = 'person' + n + '@example.test'
    const phone = '+7900000' + String(n).padStart(4, '0')
    const { id } = await who.call('register', {
      email,
      password: secret,
      policy: db.terms().id,
      accept: true,
      personal: true,
    })
    async function verify() {
      for (const [purpose, address] of [
        ['email', email],
        ['phone', phone],
      ]) {
        const { id } = await who.call('team/code', { purpose, address })
        await who.call('team/confirm', { purpose, address, id, code: await code(id) })
      }
    }
    if (confirm) await verify()
    return { ...who, id, email, phone, verify }
  }
  async function company(n: number, publish = true) {
    const who = await register(n, publish)
    const name = 'Фабрика ' + n
    const slug = 'fabric-' + n
    const { id } = await who.call('team/create', { name, slug, policy: db.terms().id, accept: true })
    const path = 'team/' + id
    const shop = 'store/' + slug
    const draft: Draft = (await who.call(path)).draft
    Object.assign(draft, {
      included: ['delivery', 'assembly'],
      phone: who.phone,
      email: who.email,
      privacy: 'Тестовая политика',
      consent: 'Тестовое согласие',
      zones: [zones[n % zones.length]],
    })
    draft.products = [
      { ...starter(n % 2 ? 'swing' : 'desk'), sku: 'M-01', price: n * 13500, status: 'available' },
    ]
    await who.call(path + '/draft', { draft, revision: 1 }, 200, {}, 'PUT')
    if (publish) await who.call(path + '/site', { action: 'publish', revision: 2 })
    const site = async () => (await who.call(shop + '/site')) as Showroom
    const project = async () => {
      const s = await site()
      return roomWith(s, [productItem(s.products[0], s.models)])
    }
    return { ...who, owner: who.id, id, path, shop, slug, draft, site, project }
  }
  async function owner() {
    const email = 'operator@example.test'
    const setup = await provision(db, email, secret)
    const auth = URI.parse(setup.uri) as TOTP
    const who = client()
    const login = () => ({ email, password: secret, code: auth.generate({ timestamp: time }) })
    await who.call('control/login', login())
    return {
      ...who,
      setup,
      login,
      renew: async () => {
        tick()
        await who.call('control/confirm', login())
      },
    }
  }
  return {
    app,
    db,
    client,
    register,
    company,
    owner,
    tick,
    code,
    close: async () => {
      await app.close()
      db.close()
    },
  }
}
export type Platform = Awaited<ReturnType<typeof platform>>
