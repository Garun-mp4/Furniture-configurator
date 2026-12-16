import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import { platform, secret } from './platform-fixture'
import { saleReady } from './requests'
const origin = 'http://127.0.0.1:3194',
  root = 'artifacts/saas'
mkdirSync(root, { recursive: true })
const f = await platform(':memory:', origin)
const a = await f.company(1),
  b = await f.company(2),
  phone = '+79259920121'
const lead = await f
  .client()
  .call(a.shop + '/submit', { ...(await saleReady(f, a, phone)), name: '=1+1' })
await f.app.listen({ host: '127.0.0.1', port: 3194 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const client = await browser.newPage({
  viewport: { width: 360, height: 740 },
  isMobile: true,
  hasTouch: true,
})
const business = await browser.newPage({
  viewport: { width: 1440, height: 940 },
  reducedMotion: 'reduce',
})
const errors: string[] = []
for (const page of [client, business]) {
  page.setDefaultTimeout(9000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (req) => {
    if (req.url().includes(phone.slice(1)) || req.url().includes(lead.number))
      errors.push('Данные в URL')
  })
}
const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const shot = async (page: Page, name: string) => {
  await page.screenshot({ path: root + '/' + name + '.png' })
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Горизонтальная прокрутка ' + name,
  )
}
async function code(purpose: string) {
  const id = f.db.value<string>(
    'SELECT id FROM challenges WHERE purpose=? AND used IS NULL ORDER BY rowid DESC LIMIT 1',
    purpose,
  )
  return f.code(id)
}
async function ask(kind: string) {
  f.tick()
  await client.getByLabel('Полный номер заявки').fill(lead.number)
  await client.getByLabel('Телефон из заявки').fill(phone)
  await client.getByLabel('Что нужно сделать').selectOption(kind)
  await client.getByLabel('Подтверждаю запрос').check()
  await click(client, 'Получить код для запроса')
  const box = client.getByLabel('Код из SMS')
  await box.waitFor()
  await box.fill(await code('privacy'))
}
async function download(page: Page, title: string) {
  const saved = page.waitForEvent('download')
  await click(page, title)
  const file = await saved
  const data = readFileSync(await file.path(), 'utf8')
  assert(
    data.includes(phone) && data.includes("'=1+1") && !data.includes(b.id) && !data.includes(secret),
  )
  await file.delete()
}
try {
  await client.goto(origin + '/s/' + a.slug + '/privacy')
  await client.getByText('Данные по заявке', { exact: true }).waitFor()
  await shot(client, 'subject-360')
  await ask('copy')
  await download(client, 'Скачать мои данные')
  await client.getByText('запрос выполнен', { exact: false }).waitFor()
  await business.goto(origin + '/app')
  await business.getByLabel('Электронная почта').fill(a.email)
  await business.getByLabel('Пароль', { exact: true }).fill(secret)
  await click(business, 'Войти')
  await click(business, 'Пропустить')
  await click(business, 'Мои данные')
  await business.getByLabel('Пароль для выгрузки').fill(secret)
  await download(business, 'Скачать выписку CSV')
  await shot(business, 'company-data')
  await business.getByText('Удаление заявки по обращению покупателя').click()
  await business.getByLabel('Полный номер заявки').fill(lead.number)
  await click(business, 'Перейти к удалению')
  const erasePassword = business.getByLabel('Пароль владельца')
  const confirmed = business.getByLabel('Проверил номер заявки и основание удаления')
  await erasePassword.pressSequentially('test-password')
  await confirmed.check()
  await business.keyboard.press('Escape')
  await business.getByLabel('Полный номер заявки').fill('a'.repeat(32))
  await click(business, 'Перейти к удалению')
  assert.equal(await erasePassword.inputValue(), '')
  assert.equal(await confirmed.isChecked(), false)
  assert(await business.getByRole('button', { name: 'Удалить обращение' }).isDisabled())
  await click(business, 'Закрыть')
  await a.call(a.path + '/site', { revision: 2, action: 'unpublish' })
  await client.goto(origin + '/data')
  await client.getByLabel('Адрес компании в Forma').fill(a.slug)
  await ask('delete')
  await click(client, 'Удалить данные заявки')
  await client.getByText('запрос выполнен', { exact: false }).waitFor()
  assert.equal((await a.call(a.path + '/leads')).length, 0)
  assert.equal(f.db.value('SELECT sum(delta) FROM quota'), 1)
  await click(business, 'Удалить компанию')
  await business.getByLabel('Введите адрес компании').fill(a.slug)
  await business.getByLabel('Текущий пароль для удаления').fill(secret)
  await click(business, 'Получить код удаления')
  const otp = business.getByLabel('Код из письма')
  await otp.waitFor()
  await otp.fill(await code('owner-delete'))
  await business.getByLabel('Подтверждаю необратимое удаление').check()
  await click(business, 'Удалить окончательно')
  await business.getByRole('heading', { name: 'Начало работы' }).waitFor()
  await a.call(a.path, undefined, 403)
  assert.equal((await b.site()).name, b.draft.name)
  assert.deepEqual(errors, [])
  console.log(
    'PASS subject and owner CSV, formula escaping, request after unpublishing, deletion and isolation',
  )
} catch (e) {
  console.log(
    (await client.locator('body').innerText()).slice(-900),
    (await business.locator('body').innerText()).slice(-900),
    errors,
  )
  await business.screenshot({ path: root + '/failed-privacy.png' })
  throw e
} finally {
  await browser.close()
  await f.close()
}
