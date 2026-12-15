import assert from 'node:assert/strict'
import { platform, secret } from './platform-fixture'
import { saleReady } from './requests'
import { chromium } from 'playwright'
const origin = 'http://127.0.0.1:3218'
const f = await platform(':memory:', origin)
const shop = await f.company(1)
await f.company(2)
const op = await f.owner()
await f.client().call(shop.shop + '/submit', await saleReady(f, shop, '+79114441116'))
await f.app.listen({ host: '127.0.0.1', port: 3218 })
const b = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const p = await b.newPage({ viewport: { width: 1140, height: 720 } })
const snap = async (name: string) => p.screenshot({ path: 'artifacts/astra/current-' + name + '.png' })
const label = (s: string) => p.getByLabel(s, { exact: true })
const btn = (name: string) => p.getByRole('button', { name, exact: true })
p.setDefaultTimeout(7500)
const list = origin + '/app?company=' + shop.id + '&tab=leads'
async function checkDates(tab: string) {
  const start = label(tab === 'finance' ? 'Создан с' : 'С даты')
  await start.fill('2028-03-13')
  await label('По дату').fill('2028-03-06')
  await p.getByRole('alert').filter({ hasText: 'Начальная дата' }).waitFor()
  assert.equal(await start.inputValue(), '2028-03-13')
  assert.equal(await label('По дату').inputValue(), '2028-03-06')
  assert.equal(await p.getByText('Нет заявок по этим условиям').count(), 0)
  if (tab === 'analytics') assert.equal(await p.locator('.pf-metrics').count(), 0)
  if (tab !== 'analytics') assert(await p.getByRole('button', { name: /Скачать CSV/ }).isDisabled())
  await snap(tab)
  await start.fill('2028-01-31')
  await label('По дату').fill('2028-01-31')
  assert.equal(await p.locator('[aria-invalid=true]').count(), 0)
  if (tab === 'leads') await p.locator('tbody button').first().waitFor()
  if (tab === 'analytics') await p.locator('.pf-metrics').waitFor()
}
try {
  await p.goto(origin + '/app')
  await label('Электронная почта').fill(shop.email)
  await label('Пароль').fill(secret)
  await btn('Войти').click()
  await p.locator('.pf-side').waitFor()
  for (const tab of ['leads', 'analytics']) {
    await p.goto(origin + '/app?company=' + shop.id + '&tab=' + tab)
    await checkDates(tab)
  }
  f.tick()
  const login = op.login()
  await p.goto(origin + '/control')
  await label('Электронная почта').fill(login.email)
  await label('Пароль').fill(secret)
  await label('Код из приложения').fill(login.code)
  await btn('Войти').click()
  await p.locator('.pf-side').waitFor()
  await p.goto(origin + '/control?tab=finance')
  await checkDates('finance')
  console.log('PASS periods')
} finally {
  await b.close()
  await f.close()
}
