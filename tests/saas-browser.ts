import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium, type Page } from 'playwright'
import { provision } from '../server/identity'
import { URI, type TOTP } from 'otpauth'
import { server } from '../server/http'
import { DB } from '../server/db'
import { config, token } from '../server/config'
import { runJobs, localInbox } from '../server/jobs'
const root = 'artifacts/saas'
mkdirSync(root, { recursive: true })
const origin = 'http://127.0.0.1:3186'
const db = new DB({
  ...config({
    FORMA_ENV: 'test',
    FORMA_URL: origin,
    FORMA_KEY: token(),
    FORMA_DATA: 'artifacts/saas/test-data',
  }),
  file: ':memory:',
})
const app = await server(db)
await app.listen({ host: '127.0.0.1', port: 3186 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const errors: string[] = []
const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, reducedMotion: 'reduce' })
function watch(p: Page) {
  p.setDefaultTimeout(9000)
  p.on('dialog', (d) => d.accept())
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  p.on('response', (r) => {
    if (r.status() >= 400 && r.status() !== 401) console.log(r.status(), new URL(r.url()).pathname)
  })
  p.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('401')) {
      console.log(m.text().slice(0, 200))
      errors.push(m.text())
    }
  })
}
watch(page)
const button = (name: string, p = page) => p.getByRole('button', { name, exact: true })
const click = (name: string, p = page) => button(name, p).click()
const fill = (name: string, value: string, p = page) => p.getByLabel(name, { exact: true }).fill(value)
async function shot(name: string, p = page) {
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: root + '/' + name + '.png' })
  const flow = await p.evaluate(() => [innerWidth, document.documentElement.scrollWidth])
  assert(flow[0] >= flow[1], name + ' overflow ' + flow)
}
async function code(type: string) {
  await runJobs(db)
  const value = localInbox(db).find((x) => x.type === type)?.code
  assert(value)
  return value
}
async function tour(count: number) {
  const dialog = page.getByRole('dialog', { name: 'Обучение' })
  if (count !== 2) await click('Быстрое обучение')
  await dialog.waitFor()
  await page.keyboard.press('ArrowRight')
  await dialog.getByText('Шаг 2 из ' + count).waitFor()
  await click('Назад')
  for (let i = 1; i <= count; i++) {
    await dialog.getByText(`Шаг ${i} из ${count}`).waitFor()
    for (const [width, height] of [
      [1440, 940],
      [360, 740],
      [740, 360],
    ]) {
      await page.setViewportSize({ width, height })
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      const ring = (await dialog.locator('.pf-ring').boundingBox())!
      const tip = (await dialog.locator('.pf-tip').boundingBox())!
      const detail = JSON.stringify({ count, i, width, ring, tip })
      assert(ring.width > 10 && ring.y >= -5 && ring.y + ring.height <= height + 5, detail)
      assert(
        tip.x >= 0 && tip.y >= 0 && tip.x + tip.width <= width && tip.y + tip.height <= height,
        detail,
      )
      assert(
        ring.x + ring.width <= tip.x ||
          tip.x + tip.width <= ring.x ||
          ring.y + ring.height <= tip.y ||
          tip.y + tip.height <= ring.y,
        detail,
      )
      if (i === 1) await shot('guide-' + count + '-' + width)
    }
    await dialog.getByRole('button', { name: i === count ? 'Готово' : 'Далее' }).click()
  }
  await page.setViewportSize({ width: 1440, height: 940 })
  await dialog.waitFor({ state: 'hidden' })
  await click('Обучение')
  await click('Подробное обучение')
  await dialog.waitFor()
  const total = await dialog.locator('progress').evaluate((el) => Number(el.getAttribute('max')))
  assert(total > count)
  for (let n = 1; n <= total; n++) {
    await dialog.getByText(`Шаг ${n} из ${total}`).waitFor()
    for (const width of [1366, 360]) {
      await page.setViewportSize({ width, height: 750 })
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      await dialog.locator('.pf-ring').waitFor()
      const ring = await dialog.locator('.pf-ring').boundingBox()
      assert(
        ring && ring.width > 10 && ring.y >= -5 && ring.y + ring.height <= 755,
        JSON.stringify({ n, width, total, ring }),
      )
      if (total > 10 && [1, 10, 15].includes(n)) await shot('lesson-' + n + '-' + width)
    }
    await dialog
      .locator('.pf-tip')
      .getByRole('button', { name: n === total ? 'Готово' : 'Далее' })
      .click()
  }
  await page.setViewportSize({ width: 1440, height: 940 })
  await click('Обучение')
  await click('Быстрое обучение')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
}
try {
  await page.goto(origin + '/business')
  await page.locator('.pf-intro h1').waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  await click('Обучение')
  await tour(4)
  await page.reload()
  await page.getByText('Создать витрину').waitFor()
  await shot('business')
  await page.getByText('Создать витрину').click()
  await tour(2)
  const email = 'join@example.test'
  await fill('Электронная почта', email)
  await fill('Пароль', token())
  await page.getByLabel('Принимаю условия сервиса').check()
  await page.getByLabel('Согласен на обработку данных для регистрации').check()
  await click('Зарегистрироваться')
  await tour(2)
  await fill('Название компании', 'Мастерская дерева')
  await page.getByPlaceholder('mebel').fill('master-test')
  await page.getByRole('checkbox').check()
  await click('Сохранить и продолжить')
  await tour(8)
  await page.getByText('Как вас найдут покупатели').waitFor()
  await click('Подтвердить контакты')
  await click('Отправить письмо')
  await page.getByLabel('Код из письма').waitFor()
  await fill('Код из письма', await code('mail'))
  await click('Подтвердить')
  await button('Изменить').first().waitFor()
  await fill('Телефон +7', '+79001112233')
  await click('Получить SMS')
  await page.getByLabel('Код из SMS').waitFor()
  await fill('Код из SMS', await code('sms'))
  await click('Подтвердить')
  await button('Изменить').nth(1).waitFor()
  await click('Настройка витрины')
  await fill('Рабочий телефон', '+79001112233')
  await fill('Почта для клиентов', email)
  await click('Далее')
  await click('Добавить зону')
  await click('Далее')
  await fill(
    'Согласие на обработку персональных данных',
    'Тестовое согласие на обработку для расчёта мебели',
  )
  await fill('Политика конфиденциальности', 'Локальная проверка согласия без реальных данных')
  await page.getByText('Черновик сохранён').waitFor()
  await page.reload()
  assert.equal(await page.getByLabel('Рабочий телефон').inputValue(), '+79001112233')
  await click('Каталог и цены')
  await shot('catalog')
  await click('Создать товар')
  await page.getByLabel('Цена, ₽', { exact: true }).fill('48000')
  await click('Проверить цену')
  await page.getByText('48 000 ₽', { exact: false }).first().waitFor()
  await click('Сделать доступным')
  await page.getByText('Все товары', { exact: true }).waitFor({ state: 'hidden' })
  await click('Настройка витрины')
  await click('К проверке')
  await click('Проверить ещё раз')
  await page.getByText('Обязательные поля заполнены').waitFor()
  await shot('publish')
  await click('Опубликовать')
  await (await import('./review-browser')).reviewPrices(page)
  await page.getByText('Перейти на сайт').waitFor()
  const popup = page.waitForEvent('popup')
  await page.getByText('Открыть форму покупателя').click()
  const form = await popup
  await form.waitForURL(origin + '/s/master-test/form')
  await button('Отправить на расчёт', form).waitFor()
  await form.close()
  await click('Обзор')
  await shot('office')
  await page.goto(origin + '/s/master-test')
  await page.locator('h1').waitFor()
  await page.waitForFunction(
    () => document.querySelector<HTMLCanvasElement>('canvas')?.style.opacity === '1',
  )
  await shot('shop')
  for (const [width, height] of [
    [360, 740],
    [740, 360],
    [768, 1024],
    [1440, 940],
  ]) {
    await page.setViewportSize({ width, height })
    await shot('shop-' + width)
  }
  const receipts: string[] = []
  async function send(p: Page, phone: string, before: number) {
    await click('Отправить на расчёт', p)
    await p.getByLabel('Где установить или доставить мебель').selectOption({ index: 1 })
    await fill('Телефон', phone, p)
    await p.getByLabel('Согласен на обработку данных для расчёта проекта').check()
    await shot('request-' + before, p)
    await click('Получить код', p)
    await p.getByLabel('Код из SMS').waitFor()
    await fill('Код из SMS', await code('sms'), p)
    await click('Подтвердить номер', p)
    await button('Отправить проект в Мастерская дерева', p).waitFor()
    assert.equal(db.value('SELECT count(*) FROM leads'), before)
    await click('Отправить проект в Мастерская дерева', p)
    await p.getByText('Проект отправлен').waitFor()
    assert.equal(db.value('SELECT count(*) FROM leads'), before + 1)
    const number = await p.getByLabel('Полный номер заявки').inputValue()
    assert(!receipts.includes(number))
    receipts.push(number)
    assert.equal(
      db.value("SELECT json_extract(quote,'$.total') FROM projects WHERE lead=?", number),
      48000,
    )
  }
  await page.locator('[data-kind=hero]').getByRole('button', { name: 'Орех' }).click()
  await page.locator('[data-kind=hero]').getByRole('slider').press('ArrowRight')
  await page.locator('[data-kind=hero]').getByRole('link', { name: 'Рассчитать в 3D' }).click()
  await click('Пропустить')
  await click('Добавить в комнату')
  await page.getByText('48 000 ₽', { exact: false }).first().waitFor()
  await shot('tenant-editor')
  let estimates = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/quote')) estimates++
  })
  await page.getByTitle('Предварительная смета').click()
  await send(page, '+79259990001', 0)
  assert.equal(estimates, 1, 'Общая смета для редактора и диалога')
  const project = JSON.parse(db.value<string>('SELECT project FROM projects'))
  assert.equal(project.items[0].body, 'walnut')
  assert.equal(project.items[0].w, 1801)
  const mobile = await browser.newPage({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
  })
  watch(mobile)
  await mobile.addInitScript(`{
    const orig=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return type==='webgl2'?null:Reflect.apply(orig,this,[type,...args])
    }
  }`)
  await mobile.goto(origin + '/s/master-test/edit')
  await mobile.getByText('Расчёт без 3D', { exact: false }).waitFor()
  await send(mobile, '+79259990002', 1)
  await mobile.close()
  console.log('PASS commercial WebGL and no-WebGL intake, independent confirmation and submit')
  const id = db.value<string>('SELECT id FROM companies')
  await page.goto(origin + '/app?company=' + id + '&tab=leads')
  await page.locator('tbody button').first().waitFor()
  await shot('inbox')
  await click('Воронка')
  await page
    .locator('.pf-board button')
    .filter({ hasText: receipts[1].slice(0, 8) })
    .click()
  assert.equal(await page.getByLabel('Номер для запроса по данным').inputValue(), receipts[1])
  await page
    .locator('.pf-order')
    .getByText(/48\s000\s₽/)
    .first()
    .waitFor()
  await page.getByText('Тест · место учтено').waitFor()
  await shot('manager')
  await page.getByLabel('Этап сделки').selectOption('measure')
  await fill('Заметка команды', 'Замер согласован')
  await click('Сохранить изменения')
  await page.getByText('Карточка обновлена').waitFor()
  await click('Создать ссылку только для чтения')
  await button('Копировать ссылку').waitFor()
  await click('Отозвать ссылку')
  await page.getByText('Отозвать ссылку').waitFor({ state: 'hidden' })
  await click('Аналитика')
  await page.locator('.pf-metric').first().waitFor()
  await shot('analytics')
  const operator = 'control@example.test',
    pass = token(),
    setup = await provision(db, operator, pass)
  const totp = URI.parse(setup.uri) as TOTP
  await page.goto(origin + '/control')
  await fill('Электронная почта', operator)
  await fill('Пароль', pass)
  await fill('Код из приложения', totp.generate())
  await click('Войти')
  await button('Компании').waitFor()
  await shot('control')
  await click('Компании')
  await click('Мастерская дерева')
  await page.getByText('Заявки и квота').waitFor()
  const card = await page.locator('body').innerText()
  assert(!card.includes('+79259990002') && card.includes('•••'))
  assert(card.includes('№ ' + receipts[1].slice(0, 8) + ' · Замер'))
  await shot('company')
  console.log(
    'PASS manager, lead history, analytics, share and revoke, TOTP login and masked company card',
  )
  const cabinet = origin + '/app?company=' + id + '&tab=billing'
  await page.goto(origin + '/s/master-test/form')
  await send(page, '+79259990003', 2)
  await page.reload()
  await page.getByText('Приём проектов временно приостановлен.', { exact: false }).first().waitFor()
  assert.equal(await page.getByLabel('Телефон', { exact: true }).count(), 0)
  assert.equal(db.value('SELECT sum(delta) FROM quota'), 3)
  await shot('limited')
  await page.goto(cabinet)
  await button('Оплатить месяц').waitFor()
  await shot('billing')
  await click('Оплатить месяц')
  const agreement = page.getByRole('dialog')
  assert.equal(await agreement.getByRole('checkbox').nth(1).isChecked(), false)
  await agreement.getByRole('checkbox').first().check()
  await click('Оплатить один раз')
  await page.getByText('Вернуться без подтверждения').click()
  await page.getByText('Продолжить оплату').waitFor()
  assert.equal(db.value('SELECT paid_once FROM companies'), 0)
  await page.getByText('Продолжить оплату').click()
  await click('Подтвердить в тесте')
  await page.getByText('Оплачено до', { exact: false }).first().waitFor()
  assert.equal(db.value('SELECT paid_once FROM companies'), 1)
  await page.goto(origin + '/s/master-test/form')
  await send(page, '+79259990004', 3)
  assert.equal(db.value('SELECT sum(delta) FROM quota'), 3)
  await page.goto(origin + '/control?tab=finance')
  await page.getByText('Сверить с магазином').waitFor()
  await shot('finance')
  await page.goto(origin + '/app?company=' + id + '&tab=leads')
  await page.locator('tbody tr').nth(3).waitFor()
  assert.equal(await page.locator('tbody tr').count(), 4)
  for (const number of receipts)
    assert.equal(
      await page
        .locator('tbody tr')
        .filter({ hasText: number.slice(0, 8) })
        .count(),
      1,
    )
  await page.goto(origin + '/control?tab=companies&id=' + id)
  await page.getByText('Заявки и квота').waitFor()
  for (const [index, number] of receipts.entries()) {
    const item = page.locator('.pf-item').filter({ hasText: '№ ' + number.slice(0, 8) })
    assert((await item.innerText()).includes(index === 3 ? 'Подписка' : 'Тест'))
  }
  assert(!(await page.locator('body').innerText()).includes('+7925999'))
  console.log(
    'PASS exactly three free leads, false browser return, successful local payment, fourth lead, owner finance',
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS registration, OTP, resume, tested price, publication, storefront WebGL, widths 360–1440',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(0, 1000))
  await page.screenshot({ path: root + '/failed.png' })
  throw e
} finally {
  await browser.close()
  await app.close()
  db.close()
}
