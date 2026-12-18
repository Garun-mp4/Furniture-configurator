import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium, type Page } from 'playwright'
import { platform } from './platform-fixture'
import { normalize } from '../src/core/catalog'
import { starter } from '../src/platform/schema'
import { productItem, roomWith } from '../src/platform/products'
import { prepareShowcase } from '../src/platform/showcase'
import { saleReady } from './requests'
import { publishDraft } from './media-fixture'
import { reviewPrices } from './review-browser'
import { template } from '../src/platform/catalogCsv'
const root = 'artifacts/commercial/'
mkdirSync(root, { recursive: true })
const origin = 'http://127.0.0.1:3289'
const f = await platform(':memory:', origin),
  db = f.db
const a = await f.company(1, false),
  b = await f.company(2),
  employee = await f.register(3)
await a.verify()
await employee.call(
  'team/join',
  await a.call(a.path + '/invite', { email: employee.email, role: 'manager' }),
)
await f.app.listen({ host: db.cfg.host, port: db.cfg.port })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const errors: string[] = []
async function screen(width: number, height: number, cookie?: string) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: width <= 390,
    hasTouch: width <= 390,
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(12000)
  if (cookie)
    await page
      .context()
      .addCookies(
        cookie.split('; ').map((v) => ({ url: origin, name: v.split('=')[0], value: v.split('=')[1] })),
      )
  return page
}
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const summary = (page: Page, text: string) => page.locator('summary').filter({ hasText: text })
async function shot(page: Page, name: string, mask: string[] = []) {
  await page.evaluate(() => document.fonts.ready)
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'overflow ' + name,
  )
  await page.screenshot({
    path: root + name + '.png',
    mask: mask.map((q) => page.locator(q)),
    maskColor: '#dedede',
  })
}
const app = origin + '/app?company=' + a.id + '&tab=',
  base = origin + '/s/' + a.slug
try {
  const owner = await screen(1440, 920, a.cookie)
  await owner.goto(origin + '/business')
  await owner.locator('.pf-example').waitFor()
  assert.equal(await owner.getByRole('dialog').count(), 0)
  await shot(owner, 'business')
  await a.call(a.path + '/draft', { draft: { ...a.draft, products: [] }, revision: 2 }, 200, {}, 'PUT')
  await owner.goto(app + 'home')
  await btn(owner, 'Пропустить').first().click()
  await owner.getByText('Добавьте товар с ценой в каталог.').waitFor()
  await btn(owner, 'Настроить изделие').click()
  await summary(owner, 'Импорт каталога CSV').click()
  const upload = async () =>
    owner
      .getByLabel('Сверить файл')
      .setInputFiles({ name: 'catalog.csv', mimeType: 'text/csv', buffer: Buffer.from(template) })
  await upload()
  await btn(owner, 'Применить к черновику').click()
  await btn(owner, 'Откатить импорт').click()
  await upload()
  await btn(owner, 'Применить к черновику').click()
  await owner.getByText('Черновик сохранён', { exact: true }).first().waitFor()
  await owner.goto(app + 'home')
  for (const name of [
    'Рассчитать образец',
    'Цена верна · отправить пробную заявку',
    'Открыть учебную карточку',
  ])
    await btn(owner, name).click()
  const passed = owner.getByText('Учебная карточка · проверка пройдена')
  await passed.waitFor()
  await owner.reload()
  await passed.waitFor()
  assert.equal(db.value('SELECT count(*) FROM leads'), 0)
  console.log('PASS business, empty company, import and undo, rehearsal and reload')
  const data = await a.call(a.path)
  const imported = data.draft.products[0]
  assert.equal(imported.sku, 'A-01')
  a.draft.products[0].name = 'Распашной шкаф для просторной прихожей с комбинированными фасадами'
  a.draft.products.push(
    { ...imported, status: 'available' },
    { ...starter('swing'), sku: 'M-03', priceMode: 'request', status: 'available' },
  )
  await a.call(a.path + '/draft', { draft: a.draft, revision: data.company.revision }, 200, {}, 'PUT')
  await owner.goto(app + 'site')
  owner.once('dialog', (d) => d.accept())
  await btn(owner, 'Опубликовать').click()
  await owner.locator('[data-price-review]').waitFor()
  assert.equal(await owner.locator('[data-price-review] article').count(), 3)
  await reviewPrices(owner)
  await owner.getByText('Состояние сайта обновлено').waitFor()
  const site = await a.site()
  assert.equal(site.products.length, 3)
  await owner.close()
  console.log('PASS 3 checked SKUs')
  const phone = await screen(390, 844)
  const session = await phone.context().newCDPSession(phone)
  await session.send('Network.enable')
  await session.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 120,
    downloadThroughput: 240000,
    uploadThroughput: 80000,
  })
  const input = (name: string) => phone.getByLabel(name, { exact: true })
  const button = (name: string) => btn(phone, name)
  await phone.goto(base + '/form?item=' + site.products[0].id, { waitUntil: 'domcontentloaded' })
  await button('Отправить на расчёт').waitFor({ timeout: 30000 })
  await session.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  })
  await input('Ширина').fill('1937')
  await input('Ширина').press('Tab')
  assert(
    await phone.evaluate(
      () =>
        document.activeElement?.matches(':focus-visible') &&
        parseFloat(getComputedStyle(document.activeElement).outlineWidth) > 0,
    ),
  )
  const tree = await phone.locator('main').ariaSnapshot()
  assert.match(tree, /spinbutton "Ширина/)
  assert.match(tree, /button "К смете"/)
  await input('Отделка').selectOption('walnut')
  await summary(phone, 'Наполнение секций').click()
  await input('Секция 1 · ящики').fill('3')
  await button('Отправить на расчёт').waitFor()
  await button('К смете').focus()
  await phone.evaluate(() => scrollTo(0, 0))
  await shot(phone, 'calculation')
  await phone.setViewportSize({ width: 844, height: 390 })
  await shot(phone, 'landscape')
  await phone.setViewportSize({ width: 360, height: 740 })
  await button('К смете').press('Enter')
  assert.equal(await phone.evaluate(() => document.activeElement?.id), 'estimate')
  await summary(phone, 'Продолжить на другом устройстве').click()
  await input('Права по ссылке').selectOption('copy')
  await button('Создать ссылку на 3 дня').click()
  const url = await phone.locator('a[href*="continue=1"]').getAttribute('href')
  await shot(phone, 'mobile-link', ['a[href*="continue=1"]'])
  await summary(phone, 'Продолжить на другом устройстве').click()
  await button('Отправить на расчёт').click()
  await input('Где установить или доставить мебель').selectOption({ index: 1 })
  await input('Телефон').fill('+79001234561')
  const verify = async () => {
    await phone.getByLabel('Согласен на обработку данных для расчёта проекта').check()
    await button('Получить код').click()
    await input('Код из SMS').waitFor()
    const id = db.value<string>(
      "SELECT id FROM challenges WHERE tenant=? AND purpose='lead' ORDER BY rowid DESC LIMIT 1",
      a.id,
    )
    const code = await f.code(id)
    const sms = await phone.context().newPage()
    await sms.bringToFront()
    await sms.close()
    await phone.bringToFront()
    await input('Код из SMS').fill(code)
    await button('Подтвердить номер').click()
    await button('Отправить проект в ' + a.draft.name).waitFor()
  }
  await verify()
  a.draft.products[0].price = 15700
  await publishDraft(a, (await a.call(a.path)).company.revision)
  await button('Отправить проект в ' + a.draft.name).click()
  await button('Принимаю изменения').waitFor()
  assert.equal(db.value('SELECT count(*) FROM leads'), 0)
  assert.match((await phone.locator('.pf-order').innerText()).replace(/\s/g, ''), /13500[\s\S]*15700/)
  await button('Принимаю изменения').click()
  f.tick()
  await verify()
  await phone.route(
    '**/submit',
    async (r) => {
      const resp = await r.fetch()
      assert.equal(resp.status(), 200)
      await r.fulfill({ status: 200, body: '', contentType: 'application/json' })
    },
    { times: 1 },
  )
  await button('Отправить проект в ' + a.draft.name).click()
  await button('Повторить отправку в ' + a.draft.name).click()
  await phone.getByText('Проект отправлен').waitFor()
  const lead = await input('Полный номер заявки').inputValue()
  const path = a.path + '/leads/' + lead
  assert.equal(db.value('SELECT count(*) FROM leads'), 1)
  assert.equal(db.value('SELECT count(*) FROM quota'), 1)
  await b.call(path, undefined, 403)
  const card = await employee.call(path)
  const original = card.projects[0],
    item = original.project.items[0]
  assert.equal(card.projects.length, 1)
  assert.deepEqual(
    [item.w, item.body, item.sections[0].drawers, original.quote.total],
    [1937, 'walnut', 3, 15700],
  )
  console.log(
    'PASS slow network, focus, accessible names, rotation, price change, SMS, loss, exact retry, isolation',
  )
  const pc = await screen(1440, 900)
  const viewing = await f
    .client()
    .call(a.shop + '/continue', { project: original.project, permission: 'view' })
  await pc.goto(base + '/form?continue=1#' + viewing.key)
  await pc.getByText('Только просмотр состава и сметы').waitFor()
  assert.equal(await btn(pc, 'Принимаю текущий расчёт · создать свою копию').count(), 0)
  assert.match(await pc.locator('main').innerText(), /ящики · 3/)
  await pc.goto(url!)
  await btn(pc, 'Принимаю текущий расчёт · создать свою копию').waitFor()
  await pc.getByText(/Исходная смета/).waitFor()
  assert.match((await pc.locator('main').innerText()).replace(/\s/g, ''), /13500[\s\S]*15700/)
  await btn(pc, 'Принимаю текущий расчёт · создать свою копию').click()
  await btn(pc, 'Спроектировать комнату в 3D').click()
  const skip = btn(pc, 'Пропустить'),
    back = btn(pc, 'Без 3D')
  await skip.or(back).first().waitFor({ timeout: 30000 })
  if (await skip.isVisible()) await skip.click()
  await back.waitFor()
  await pc.locator('.stage canvas').first().waitFor()
  assert(
    await pc
      .locator('.card .try-model')
      .first()
      .evaluate(
        (el) =>
          el.getBoundingClientRect().right <=
          el.closest('.card')!.querySelector('.quick-add')!.getBoundingClientRect().left,
      ),
  )
  await shot(pc, 'room')
  await back.click()
  await btn(pc, 'Отправить на расчёт').waitFor()
  assert.equal(await pc.getByLabel('Ширина', { exact: true }).inputValue(), '1937')
  assert.equal(await pc.getByLabel('Отделка', { exact: true }).inputValue(), 'walnut')
  await pc.getByLabel('Ширина', { exact: true }).fill('1920')
  await pc.getByLabel('Ширина', { exact: true }).blur()
  await btn(pc, 'Отправить на расчёт').waitFor()
  console.log('PASS phone to PC, current price, 3D, return to editing')
  const copy = structuredClone(original.project)
  copy.items[0] = normalize({ ...item, w: 1920 })
  f.tick()
  const { id } = await employee.call(path + '/version', { source: original.id, project: copy })
  const manager = await screen(1440, 920, employee.cookie)
  await manager.goto(app + 'leads#lead-' + lead)
  await manager.getByLabel('Версия', { exact: true }).selectOption(id)
  await summary(manager, 'Сравнить версии с выбранной').click()
  await btn(manager, 'Предложение для печати и согласования').click()
  const proposal = await manager.locator('a[href*="/project?offer=1"]').getAttribute('href')
  await pc.goto(proposal!)
  await btn(pc, 'Запросить замер').waitFor()
  assert.match(await pc.locator('article').innerText(), /1920/)
  await shot(pc, 'offer', ['.pf-proposal header span'])
  await btn(pc, 'Запросить замер').click()
  await pc.getByText('Ответ записан для версии ' + id.slice(0, 8)).waitFor()
  assert.equal((await employee.call(path)).projects[1].project.items[0].w, 1937)
  await btn(manager, 'Отозвать ссылку').click()
  await btn(manager, 'Отозвать ссылку').waitFor({ state: 'detached' })
  await pc.reload()
  await pc.getByText(/доступ отозван/).waitFor()
  console.log('PASS manager, version comparison, offer, measurement, revoked access')
  const latest = await a.site()
  const project = roomWith(
    latest,
    [0, 1, 2, 1, 0].map((i) => productItem(latest.products[i], latest.models)),
  )
  const q = await a.call(a.shop + '/quote', { project })
  assert(q.quote.partial)
  const second = await a.call(a.shop + '/submit', {
    ...(await saleReady(f, a, '+79001234562')),
    project,
    signature: q.signature,
  })
  const multi = await employee.call(a.path + '/leads/' + second.number + '/share', {
    id: second.project,
    days: 2,
    offer: true,
  })
  await pc.goto(multi.url)
  await pc.getByText(/Известная часть/).waitFor()
  await pc.evaluate(() => document.fonts.ready)
  const pdf = await pc.pdf({
    path: root + 'example.pdf',
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
  })
  const pages = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length ?? 0
  assert(pages >= 2)
  console.log('PASS partial offer, PDF pages', pages)
  const experiment = await f.company(5)
  const { blocks, patch } = prepareShowcase(experiment.draft)
  Object.assign(experiment.draft, patch, { blocks, experiment: 'form' })
  await publishDraft(experiment, 2)
  const tablet = await screen(768, 1024)
  const shop = origin + '/s/' + experiment.slug
  await tablet.goto(shop)
  await tablet.locator('.hero .primary').click()
  await btn(tablet, 'Отправить на расчёт').waitFor()
  const count = await tablet.locator('.pf-simple-choice .pf-item').count()
  assert(count > 1)
  await tablet.reload()
  await btn(tablet, 'Отправить на расчёт').waitFor()
  assert.equal(await tablet.locator('.pf-simple-choice .pf-item').count(), count)
  assert.equal(count, 5)
  await shot(tablet, 'experiment')
  await tablet.goto(shop + '/edit?item=' + experiment.draft.products[0].id)
  await btn(tablet, 'Отправить на расчёт').waitFor()
  assert.equal(
    db.value(
      "SELECT COUNT(DISTINCT session) FROM events WHERE company=? AND kind IN ('visit','editor')",
      experiment.id,
    ),
    1,
  )
  assert.equal(
    db.value(
      "SELECT count(*) FROM events WHERE company=? AND (variant!='form' OR (kind='editor' AND actual!='form'))",
      experiment.id,
    ),
    0,
  )
  const fallback = await screen(768, 1024)
  await fallback.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await fallback.goto(base + '/edit?item=' + site.products[0].id)
  await btn(fallback, 'Отправить на расчёт').waitFor()
  assert(
    db.value(
      "SELECT count(*) FROM events WHERE company=? AND kind='editor' AND fallback='no-webgl'",
      a.id,
    ),
  )
  await fallback.evaluate(() => {
    document.documentElement.style.zoom = '2'
  })
  await shot(fallback, 'zoom')
  assert.deepEqual(errors, [])
  console.log('PASS full room in form cohort, reload, product, WebGL unavailable, font zoom')
} finally {
  await browser.close()
  await f.close()
}
