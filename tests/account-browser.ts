import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'
import { readFileSync } from 'node:fs'
import { platform, secret } from './platform-fixture'
import { token, uid } from '../server/config'
import { saleReady } from './requests'

const origin = 'http://127.0.0.1:3220'
const f = await platform(':memory:', origin)
const shop = await f.company(1)
const staff = await f.register(2)
await f.app.listen({ host: '127.0.0.1', port: 3220 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const errors: string[] = []
function watch(p: Page) {
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(10000)
}
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
async function login(p: Page, email: string, password: string) {
  await p.getByLabel('Электронная почта', { exact: true }).fill(email)
  await p.getByLabel('Пароль', { exact: true }).fill(password)
  await button(p, 'Войти').click()
}
try {
  const company = origin + '/app?company=' + shop.id + '&tab='
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  const p = await context.newPage()
  watch(p)
  await p.goto(company + 'team')
  await login(p, shop.email, secret)
  await p.getByLabel('Почта сотрудника').fill(staff.email)
  await p.getByLabel('Права', { exact: true }).selectOption('manager')
  await button(p, 'Пригласить в команду').click()
  await button(p, 'Отозвать').waitFor()
  const m = await browser.newPage({ viewport: { width: 360, height: 740 } })
  watch(m)
  await m.goto(origin + '/app')
  await button(m, 'Не помню пароль').click()
  const resetEmail = m.getByLabel('Электронная почта')
  const resetPassword = m.getByLabel('Новый пароль', { exact: true })
  const resetCode = m.getByLabel('Код из письма')
  await resetEmail.fill('other@example.test')
  await button(m, 'Получить код').click()
  await resetPassword.pressSequentially('test-password')
  await resetCode.pressSequentially('123456')
  await resetEmail.fill(staff.email)
  assert.equal(await resetCode.count(), 0)
  f.tick()
  const response = m.waitForResponse((r) => r.url().endsWith('/reset/request'))
  await button(m, 'Получить код').click()
  const { id } = await (await response).json()
  const password = token()
  await resetCode.waitFor()
  assert.equal(await resetCode.inputValue(), '')
  assert.equal(await resetPassword.inputValue(), '')
  await resetCode.fill(await f.code(id))
  await m.getByLabel('Новый пароль', { exact: true }).fill(password)
  await button(m, 'Задать пароль').click()
  await button(m, 'Войти').waitFor()
  await login(m, staff.email, password)
  await button(m, 'Принять приглашение').click()
  await m.waitForURL(company + 'home')
  await m.getByRole('button', { name: 'Быстрое обучение' }).click()
  await m.getByText('Шаг 1 из 4').waitFor()
  await button(m, 'Пропустить').click()
  await m.goto(company + 'leads')
  await m.getByText('Нет заявок по этим условиям').waitFor()
  assert.equal(await m.getByRole('button', { name: /Скачать CSV/ }).count(), 0)
  console.log('PASS recovery, team invitation and empty mobile inbox')
  const other = await p.context().newPage()
  watch(other)
  for (const tab of [p, other]) {
    await tab.goto(company + 'setup')
    await tab.getByLabel('Название компании').waitFor()
  }
  const name = 'Мастерская мебели для загородных домов, квартир и общественных пространств на Волге'
  await p.getByLabel('Название компании').fill(name)
  await p.getByText('Черновик сохранён').waitFor()
  const copy = 'Мастерская на Волге'
  await other.getByLabel('Название компании').fill(copy)
  const file = other.waitForEvent('download')
  await button(other, 'Скачать свой черновик').click()
  assert.equal(JSON.parse(readFileSync(await (await file).path(), 'utf8')).name, copy)
  assert.equal((await shop.call(shop.path)).draft.name, name)
  assert.equal((await shop.site()).name, shop.draft.name)
  other.once('dialog', (d) => d.accept())
  await button(other, 'Отменить правки').click()
  await other.waitForFunction(
    (name) =>
      document.querySelector<HTMLInputElement>('input[aria-label="Название компании"]')?.value === name,
    name,
  )
  await other.close()
  await p.setViewportSize({ width: 360, height: 740 })
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log('PASS concurrent draft conflict, download, reload and publication unchanged')
  const { number } = await f
    .client()
    .call(shop.shop + '/submit', await saleReady(f, shop, '+79114441116'))
  // Synthetic contacts for a long paid inbox. Only the original row is used to open a project.
  f.db.tx(() => {
    for (let i = 1; i <= 999; i++) {
      const id = uid()
      const contact = f.db.seal(
        { name: name + ' ' + i, phone: '+7911' + String(i).padStart(7, '0'), comment: '' },
        'lead:' + id,
      )
      f.db.run(
        `INSERT INTO leads(id,company,contact_key,contact,city,source,campaign,created,updated,trial,zone_version,policy,verified)
 SELECT ?,company,?,?,city,source,campaign,created-?,updated,0,zone_version,policy,verified FROM leads WHERE id=?`,
        id,
        uid(),
        contact,
        i,
        number,
      )
    }
  })
  await m.setViewportSize({ width: 1280, height: 800 })
  const start = performance.now()
  await m.reload()
  await m.locator('tbody tr').nth(999).waitFor({ state: 'attached' })
  const loaded = performance.now()
  const search = m.locator('input[type=search]')
  await search.fill('на Волге 999')
  await m.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1)
  console.log(
    '1000 leads, reload/search ms',
    Math.round(loaded - start),
    Math.round(performance.now() - loaded),
  )
  await search.fill('неизвестный клиент')
  await m.getByText('Нет заявок по этим условиям').waitFor()
  await search.fill('')
  const last = m.locator('tbody tr').nth(999)
  await last.scrollIntoViewIfNeeded()
  assert(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await m.screenshot({ path: 'artifacts/astra/long-list.png', animations: 'disabled' })
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await f.close()
}
