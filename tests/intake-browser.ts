import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { platform } from './platform-fixture'
import { minute } from '../server/config'
import { runJobs } from '../server/jobs'
import { publishDraft } from './media-fixture'
import { secret } from './platform-fixture'

const root = 'artifacts/saas'
const origin = 'http://127.0.0.1:3195'
mkdirSync(root, { recursive: true })
const f = await platform(':memory:', origin),
  db = f.db
const a = await f.company(1),
  b = await f.company(2),
  operator = await f.owner()
await f.app.listen({ host: db.cfg.host, port: db.cfg.port })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const page = await browser.newPage({
  viewport: { width: 360, height: 740 },
  isMobile: true,
  hasTouch: true,
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(7500)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true })
const input = (name: string) => page.getByLabel(name, { exact: true })
const shot = async (name: string) => {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: root + '/' + name + '.png' })
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Горизонтальная прокрутка ' + name,
  )
}
try {
  const showroom = await f.company(3)
  const product = showroom.draft.products[0]
  Object.assign(product, { shelves: 1, drawers: 0, rod: false, maxSections: 4, sections: 1 })
  product.w.step = 100
  await publishDraft(showroom, 2)
  const base = origin + '/s/' + showroom.slug
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(base + '/form')
  await button('Отправить на расчёт').waitFor()
  await input('Секции').fill('4')
  await button('Отправить на расчёт').waitFor()
  await page.reload()
  await button('Отправить на расчёт').waitFor()
  assert.equal(await input('Секции').inputValue(), '4')
  assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth))

  const tablet = await browser.newPage({
    viewport: { width: 1366, height: 768 },
    reducedMotion: 'reduce',
  })
  tablet.on('pageerror', (e) => errors.push(e.message))
  await tablet.goto(base + '/edit?via=salon&tablet=1&item=' + product.id)
  await tablet.getByRole('button', { name: 'Пропустить', exact: true }).click()
  const width = tablet.getByRole('spinbutton', { name: 'Ширина', exact: true })
  await width.fill('1996')
  await width.press('Enter')
  assert.equal(await width.inputValue(), '2000')
  const add = tablet.getByRole('button', { name: 'Добавить в комнату', exact: true })
  await add.click()
  await tablet.waitForFunction(() => history.state?.formaDraft)
  await tablet.reload()
  await add.waitFor()
  assert.equal(await width.inputValue(), String(product.w.value))
  await tablet.close()
  console.log('PASS narrow form, catalog limits, custom size step and showroom isolation')

  await page.setViewportSize({ width: 360, height: 740 })
  const path = origin + '/s/' + a.slug + '/form'
  await page.goto(path + '?via=manager')
  await button('Отправить на расчёт').click()
  await input('Телефон').pressSequentially('+79101234001')
  await input('Ширина').focus()
  await input('Ширина').blur()
  assert.equal(await input('Телефон').count(), 1)
  assert.equal(await input('Телефон').inputValue(), '+79101234001')
  await input('Ширина').fill('1937')
  await input('Ширина').blur()
  await input('Отделка').selectOption('walnut')
  await button('Отправить на расчёт').waitFor()
  await page.reload()
  await button('Отправить на расчёт').waitFor()
  assert.equal(await input('Ширина').inputValue(), '1937')
  assert.equal(await input('Отделка').inputValue(), 'walnut')
  const download = page.waitForEvent('download')
  await button('Скачать проект JSON').click()
  const file = readFileSync(await (await download).path()!)
  assert.equal(JSON.parse(file.toString()).items[0].w, 1937)
  await page.locator('summary').filter({ hasText: 'Мои проекты и импорт' }).click()
  await page.locator('[type=file]').setInputFiles({
    name: 'other.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(await b.project())),
  })
  await page.getByText('Этот файл можно открыть только', { exact: false }).waitFor()
  await page
    .locator('[type=file]')
    .setInputFiles({ name: 'copy.json', mimeType: 'application/json', buffer: file })
  await page.getByText('1937 ×', { exact: false }).waitFor()
  await page.reload()
  await page.getByText('1937 ×', { exact: false }).waitFor()
  await shot('simple-restore')
  console.log('PASS form restoration, import, isolation and chosen finish')
  await button('Отправить на расчёт').click()
  await input('Где установить или доставить мебель').selectOption({ index: 1 })
  await input('Телефон').pressSequentially('+79101234001')
  await input('Имя, если хотите').pressSequentially('Анна')
  await input('Комментарий').pressSequentially('Шкаф')
  assert.equal(await input('Телефон').inputValue(), '+79101234001')
  assert.equal(await input('Имя, если хотите').inputValue(), 'Анна')
  assert.equal(await input('Комментарий').inputValue(), 'Шкаф')
  await page.getByLabel('Согласен на обработку данных для расчёта проекта').check()
  const send = async () => {
    await button('Получить код').click()
    await input('Код из SMS').waitFor()
    return db.value<string>(
      "SELECT id FROM challenges WHERE tenant=? AND purpose='lead' ORDER BY rowid DESC LIMIT 1",
      a.id,
    )
  }
  await send()
  const failed = {
    sms: async () => {
      throw new Error('Временная ошибка')
    },
  }
  await runJobs(db, failed, 2, 'codes')
  f.tick(7000)
  await runJobs(db, failed, 2, 'codes')
  await page.getByText('Не удалось подтвердить отправку кода', { exact: false }).waitFor()
  await shot('simple-sms')
  await button('Изменить номер').click()
  await input('Телефон').fill('+79101234002')
  const second = await send()
  const old = await f.code(second)
  f.tick(6 * minute)
  await input('Код из SMS').fill(old)
  await button('Подтвердить номер').click()
  await page.getByText('Код истёк', { exact: false }).waitFor()
  assert.equal(db.value('SELECT count(*) FROM quota'), 0)
  const third = await send()
  await input('Код из SMS').fill(await f.code(third))
  await button('Подтвердить номер').click()
  await button('Отправить проект в ' + a.draft.name).waitFor()
  a.draft.products[0].price = 15700
  a.draft.chat = 'https://t.me/forma_test_fixture'
  await publishDraft(a, 2)
  await button('Отправить проект в ' + a.draft.name).click()
  await button('Принимаю изменения').waitFor()
  assert.equal(db.value('SELECT count(*) FROM quota'), 0)
  await button('Принимаю изменения').click()
  await page.getByLabel('Согласен на обработку данных для расчёта проекта').check()
  f.tick()
  const fourth = await send()
  await input('Код из SMS').fill(await f.code(fourth))
  await button('Подтвердить номер').click()
  let lost = false
  await page.route('**/submit', async (route) => {
    if (lost) {
      await route.continue()
      return
    }
    const response = await route.fetch()
    assert.equal(response.status(), 200)
    lost = true
    await route.fulfill({ status: 200, body: '', contentType: 'application/json' })
  })
  await button('Отправить проект в ' + a.draft.name).click()
  await button('Повторить отправку в ' + a.draft.name).waitFor()
  await button('Повторить отправку в ' + a.draft.name).click()
  await page.getByText('Проект отправлен').waitFor()
  assert.equal(db.value('SELECT count(*) FROM quota'), 1)
  assert.equal(db.value('SELECT count(*) FROM projects'), 1)
  assert.equal(db.value("SELECT json_extract(quote,'$.total') FROM projects"), 15700)
  assert.equal(db.value<string>("SELECT json_extract(detail,'$.actual') FROM leads"), 'form')
  assert.equal(db.value<string>("SELECT json_extract(detail,'$.variant') FROM leads"), 'configurator')
  assert.equal(db.value<string>("SELECT json_extract(detail,'$.fallback') FROM leads"), 'direct-form')
  assert.equal(db.value<string>('SELECT source FROM leads'), 'manager')
  assert(!(await page.evaluate(() => JSON.stringify(localStorage).includes('79101234'))))
  console.log(
    'PASS failed transport, number change, expired code, repricing, lost receipt and exact retry',
  )
  // Inspect the prepared text only. Never navigate to an external chat in a test.
  const href = await page.getByRole('link', { name: 'Открыть чат' }).getAttribute('href')
  const text = new URL(href!).searchParams.get('text')!
  const lead = await input('Полный номер заявки').inputValue()
  assert(!text.includes(lead) && !text.includes('79101234') && !text.includes('1937'))
  const staffLink = text.split('\n')[1]
  assert.equal(staffLink, origin + '/app?company=' + a.id + '&tab=leads#ref-' + lead.slice(0, 8))
  await page.goto(staffLink)
  await button('Войти').waitFor()
  assert(!(await page.locator('body').innerText()).includes('79101234'))
  await input('Электронная почта').fill(a.email)
  await input('Пароль').fill(secret)
  await button('Войти').click()
  const search = input('Поиск по номеру, имени или городу')
  await search.waitFor()
  assert.equal(await search.inputValue(), lead.slice(0, 8))
  assert.equal(await page.locator('tbody tr').count(), 1)
  await b.call('team/join', await a.call(a.path + '/invite', { email: b.email, role: 'manager' }))
  await button('Все разделы').click()
  await button('Команда').click()
  await button('Обновить список').click()
  await button('Передать владение').click()
  const pw = input('Текущий пароль')
  assert.equal(await pw.getAttribute('type'), 'password')
  await pw.fill(secret)
  await pw.press('Escape')
  await button('Передать владение').click()
  assert.equal(await pw.inputValue(), '')
  await pw.fill(secret)
  await button('Подтвердить передачу').click()
  await button('Передать владение').waitFor({ state: 'detached' })
  await page.getByText('Сотрудники', { exact: true }).waitFor()
  assert.equal((await b.call(a.path)).role, 'owner')
  await a.call(a.path + '/leads', undefined, 403)
  console.log('PASS restricted chat reference, sign-in and confirmed change of owner')
  await page
    .context()
    .addCookies([
      { url: origin, name: operator.cookie.split('=')[0], value: operator.cookie.split('=')[1] },
    ])
  await page.goto(origin + '/control?tab=ops')
  await button('Изменить предел SMS').waitFor()
  for (const [width, height] of [
    [360, 740],
    [740, 360],
    [768, 1024],
    [1440, 940],
  ]) {
    await page.setViewportSize({ width, height })
    await shot('ops-' + width)
  }
  await button('Изменить предел SMS').click()
  await input('Попыток за сутки').fill('0')
  await input('Причина').fill('Проверка остановки')
  await page.getByLabel('Подтверждаю действие и его последствия').check()
  await button('Выполнить').click()
  const prompt = page.getByRole('dialog')
  const login = operator.login()
  await prompt.getByLabel('Электронная почта').fill(login.email)
  await prompt.getByLabel('Пароль', { exact: true }).fill(secret)
  await prompt.getByLabel('Код из приложения').fill(login.code)
  await prompt.locator('form button[type=submit],form button.pf-primary').first().click()
  await page.getByText('Отправка SMS приостановлена', { exact: true }).waitFor()
  assert.equal(db.value('SELECT sms_cap FROM safety'), 0)
  assert.deepEqual(errors, [])
  console.log('PASS CRM operations at 360–1440, operator confirmation and emergency stop')
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(0, 1250))
  await page.screenshot({ path: root + '/intake-error.png' })
  throw e
} finally {
  await browser.close()
  await f.close()
}
