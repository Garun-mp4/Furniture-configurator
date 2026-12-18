import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'
import { mkdirSync } from 'node:fs'
import { platform, secret } from './platform-fixture'
const origin = 'http://127.0.0.1:3193',
  root = 'artifacts/saas'
mkdirSync(root, { recursive: true })
const f = await platform(':memory:', origin)
const a = await f.company(1),
  owner = await f.owner()
await f.app.listen({ host: '127.0.0.1', port: 3193 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const client = await browser.newPage({ viewport: { width: 1440, height: 940 }, reducedMotion: 'reduce' })
const admin = await browser.newPage({ viewport: { width: 1440, height: 940 }, reducedMotion: 'reduce' })
const errors: string[] = []
for (const page of [client, admin]) {
  page.setDefaultTimeout(11000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept())
}
const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const shot = async (page: Page, name: string) => {
  await page.screenshot({ path: root + '/' + name + '.png' })
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Горизонтальная прокрутка ' + name,
  )
}
async function verify(action: string) {
  f.tick()
  const creds = owner.login()
  await admin.getByLabel('Электронная почта').fill(creds.email)
  await admin.getByLabel('Пароль', { exact: true }).fill(creds.password)
  await admin.getByLabel('Код из приложения').fill(creds.code)
  await click(admin, action)
}
async function decision(title: string, why: string, confirm = false) {
  await click(admin, title)
  const modal = admin.getByRole('dialog')
  await modal.getByRole('textbox').fill(why)
  await modal.getByRole('checkbox').check()
  await click(admin, 'Выполнить')
  if (confirm) await verify('Подтвердить')
  await modal.waitFor({ state: 'hidden' })
}
async function agree(title: string) {
  await click(client, title)
  const modal = client.getByRole('dialog')
  await modal.getByRole('checkbox').check()
  await click(client, 'Подтвердить')
  await modal.waitFor({ state: 'hidden' })
}
try {
  await client.goto(origin + '/app')
  await client.getByLabel('Электронная почта').fill(a.email)
  await client.getByLabel('Пароль', { exact: true }).fill(secret)
  await click(client, 'Войти')
  await click(client, 'Пропустить')
  await click(client, 'Услуги')
  await click(client, 'Заполнить бриф')
  await client
    .getByLabel('Описание задачи')
    .fill('Нужен светлый сайт с авторской коллекцией мебели из дуба.')
  await client.getByLabel('Разрешаю Forma').check()
  await click(client, 'Отправить бриф')
  await client.locator('span.pf-badge', { hasText: 'Бриф отправлен' }).waitFor()
  await admin.goto(origin + '/control')
  await verify('Войти')
  await click(admin, 'Дизайн и производство')
  await click(admin, 'Открыть заказ')
  await admin.getByLabel('Стоимость, ₽').fill('35000')
  await admin.getByLabel('Срок, МСК').fill('2028-03-01')
  await shot(admin, 'production-offer')
  await decision('Предложить условия', 'Тема Ателье и новая секция на первом экране', true)
  await admin.getByText('Согласование условий', { exact: true }).first().waitFor()
  await client.reload()
  await agree('Принять условия')
  await click(client, 'К оплате услуги')
  await click(client, 'Оплатить услугу')
  const buy = client.getByRole('dialog')
  assert.equal(await buy.getByRole('checkbox').count(), 1)
  await buy.getByRole('checkbox').check()
  await click(client, 'Оплатить один раз')
  await click(client, 'Подтвердить в тесте')
  await client.getByText('Операции и документы').waitFor()
  assert.equal(f.db.company(a.id).paid_once, 0)
  await admin.reload()
  await decision('Взять в работу', 'Подтверждена разовая оплата')
  await admin.getByText('В работе', { exact: true }).first().waitFor()
  await admin.getByLabel('Тема заказа').selectOption('atelier')
  const title = 'Мастерская мебели для дома'
  await admin.getByLabel('Заголовок секции').fill(title)
  await click(admin, 'Добавить блок')
  await click(admin, 'Авторская коллекция')
  await click(admin, 'Добавить · Афиша')
  await admin.getByLabel('Заголовок секции').fill('Коллекция из дуба')
  await click(admin, 'Сохранить версию')
  const link = admin.getByRole('link', { name: /Проверить версию/ })
  await link.waitFor()
  const test = await browser.newPage()
  await test.goto((await link.getAttribute('href'))!)
  await test.getByRole('heading', { name: title }).waitFor({ timeout: 11000 })
  const key = (await link.getAttribute('href'))!.split('#')[1]
  await test.close()
  await decision('Отправить на согласование', 'Проверьте главную страницу и коллекцию')
  await f.client().call('preview', { key }, 410)
  await client.setViewportSize({ width: 360, height: 740 })
  await click(client, 'Все разделы')
  await click(client, 'Услуги')
  await client.getByRole('link', { name: /Посмотреть версию/ }).waitFor()
  await shot(client, 'approval-360')
  await agree('Согласовать результат')
  await client.locator('span.pf-badge', { hasText: 'Согласовано в черновике' }).waitFor()
  assert.equal((await a.site()).theme, 'forma')
  await client.setViewportSize({ width: 1440, height: 940 })
  await click(client, 'К черновику')
  await client.getByText('Atelier, индивидуальная тема', { exact: false }).first().waitFor()
  await click(client, 'Опубликовать')
  await (await import('./review-browser')).reviewPrices(client)
  await client.getByText('Состояние сайта обновлено').waitFor()
  assert.equal((await a.site()).theme, 'atelier')
  assert.equal((await a.site()).blocks[0].title, title)
  assert.equal(f.db.value('SELECT status FROM orders'), 'done')
  await click(client, 'Каталог и цены')
  await client.getByLabel('Изменить фиксированные цены').fill('10')
  await click(client, 'Сравнить цены')
  await click(client, 'Применить к черновику')
  await client.getByText('Черновик сохранён').waitFor()
  await client.getByText('Версии прайса и товаров').click()
  await click(client, 'Сравнить версию № 2')
  await client.getByLabel('Заменить товары и прайс').check()
  await click(client, 'Восстановить в черновике')
  await client.getByText('Версия перенесена в черновик', { exact: false }).waitFor()
  assert.equal((await a.call(a.path)).draft.products[0].price, 13500)
  assert.deepEqual(errors, [])
  console.log(
    'PASS production, MFA, brief, one-time order, layout, private preview, mobile approval and publication',
  )
} catch (error) {
  console.error(
    'BUSINESS',
    (await client.locator('body').innerText()).slice(-900),
    'ADMIN',
    (await admin.locator('body').innerText()).slice(-900),
    errors,
  )
  throw error
} finally {
  await browser.close()
  await f.close()
}
