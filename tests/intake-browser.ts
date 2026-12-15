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
  const path = origin + '/s/' + a.slug + '/form'
  await page.goto(path + '?via=manager')
  await input('Ширина').fill('1937')
  await input('Ширина').blur()
  await input('Отделка').selectOption('walnut')
  await button('Получить точный расчёт').waitFor()
  await page.reload()
  await button('Получить точный расчёт').waitFor()
  assert.equal(await input('Ширина').inputValue(), '1937')
  assert.equal(await input('Отделка').inputValue(), 'walnut')
  const download = page.waitForEvent('download')
  await button('Скачать проект JSON').click()
  const file = readFileSync(await (await download).path()!)
  assert.equal(JSON.parse(file.toString()).items[0].w, 1937)
  await page.locator('summary').filter({ hasText: 'Мои проекты и импорт' }).click()
  await page
    .locator('[type=file]')
    .setInputFiles({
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
  await button('Получить точный расчёт').click()
  await input('Где установить или доставить мебель').selectOption({ index: 1 })
  await input('Телефон').fill('+79101234001')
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
  assert.equal(db.value<string>("SELECT json_extract(detail,'$.variant') FROM leads"), 'form')
  assert.equal(db.value<string>('SELECT source FROM leads'), 'manager')
  assert(!(await page.evaluate(() => JSON.stringify(localStorage).includes('79101234'))))
  console.log(
    'PASS failed transport, number change, expired code, repricing, lost receipt and exact retry',
  )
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
