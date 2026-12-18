import { embedOnHost } from './widget-fixture'
import assert from 'node:assert/strict'
import { processAsset } from '../server/assetWorker'
import { testMovie } from './media-fixture'
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import { platform, secret } from './platform-fixture'
const origin = 'http://127.0.0.1:3188',
  root = 'artifacts/saas'
mkdirSync(root, { recursive: true })
const f = await platform(':memory:', origin)
const a = await f.company(1)
await f.app.listen({ host: '127.0.0.1', port: 3188 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, reducedMotion: 'reduce' })
page.setDefaultTimeout(11000)
page.on('dialog', (d) => d.accept())
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
const shot = async (name: string) => {
  await page.screenshot({ path: root + '/' + name + '.png' })
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Горизонтальная прокрутка ' + name,
  )
}
async function checkCards(selector: string) {
  const elements = page.locator(selector)
  await elements.first().waitFor()
  assert(
    await elements.evaluateAll((nodes) =>
      nodes.every((node) => {
        const css = getComputedStyle(node)
        return (
          css.backgroundColor === 'rgba(0, 0, 0, 0)' &&
          css.borderWidth === '0px' &&
          css.boxShadow === 'none'
        )
      }),
    ),
    selector,
  )
}
try {
  const site = await a.site()
  const catalog = site.blocks.find((b) => b.kind === 'catalog')!
  await page.route(
    '**/api/' + a.shop + '/site',
    (route) =>
      route.fulfill({
        json: {
          ...site,
          blocks: [{ ...catalog, kind: 'categories', layout: 'compact' }],
          products: [0, 1, 2].map((i) => ({
            ...site.products[0],
            id: 'item-' + i,
            sku: 'TEST-' + i,
            category: 'Раздел ' + i,
          })),
        },
      }),
    { times: 1 },
  )
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto(origin + '/s/' + a.slug)
  await checkCards('.pf-good, .pf-good img')
  await click('Следующий товар')
  await page.waitForFunction(() => document.querySelector('.pf-goods')!.scrollLeft > 0)
  await click('Предыдущий товар')
  await page.waitForFunction(() => document.querySelector('.pf-goods')!.scrollLeft === 0)
  await click('Раздел 1')
  assert.equal(await page.locator('.pf-good').count(), 1)
  assert.equal(await page.locator('.pf-shelf-nav').count(), 0)
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.goto(origin + '/app')
  await page.getByLabel('Электронная почта').fill(a.email)
  await page.getByLabel('Пароль', { exact: true }).fill(secret)
  await click('Войти')
  await click('Пропустить')
  await click('Дизайн сайта')
  await page.getByLabel('Заголовок секции').fill('Мебель для вашего дома')
  const canvas = page.frameLocator('iframe[title="Макет витрины"]')
  await canvas.getByRole('heading', { name: 'Мебель для вашего дома' }).waitFor()
  await shot('inspector')
  await click('Добавить блок')
  await checkCards('.pf-pattern-categories button')
  await click('Все блоки')
  await checkCards('.pf-choices button')
  assert.equal(await page.locator('.pf-choices button').count(), 47)
  await click('Категории')
  await click('Первый экран')
  await page.frameLocator('.pf-mini iframe').first().locator('img').waitFor()
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll<HTMLIFrameElement>('.pf-mini iframe')).every(
      (el) => el.contentDocument?.querySelector('img')?.naturalWidth,
    ),
  )
  await shot('block-library')
  await click('Добавить · Разворот')
  const second = canvas.locator('main>section').nth(1)
  await second.locator('.pf-shop-hero').waitFor()
  await page.getByLabel('Макет блока').selectOption('compact')
  await page.getByLabel('Заголовок секции').fill('Новая обложка')
  await page.getByLabel('Макет блока').selectOption('feature')
  await second.getByText('Новая обложка').waitFor()
  await second.getByLabel('Удалить блок 2', { exact: true }).click()
  await click('Вернуть')
  await second.getByText('Новая обложка').waitFor()
  await second.getByLabel('Удалить блок 2', { exact: true }).click()
  await canvas.getByRole('button', { name: 'Изменить блок 1 · Первый экран' }).click()
  const description = canvas.locator('.pf-shop-try .pf-stack > p').first()
  const bounds = (await description.boundingBox())!
  await page.mouse.dblclick(bounds.x + 12, bounds.y + 8)
  const inline = canvas.getByLabel('Описание на макете')
  await inline.fill('Временный текст')
  await inline.press('Escape')
  assert.equal(await page.getByLabel('Описание секции').inputValue(), a.draft.blocks[0].subtitle)
  await canvas.getByRole('button', { name: 'Изменить заголовок на макете' }).click()
  const heading = canvas.getByLabel('Заголовок на макете')
  await heading.fill('Проверка правок')
  await heading.press('Enter')
  assert.equal(await page.getByLabel('Заголовок секции').inputValue(), 'Проверка правок')
  await click('Отменить правку')
  assert.equal(await page.getByLabel('Заголовок секции').inputValue(), 'Мебель для вашего дома')
  await click('Повторить правку')
  assert.equal(await page.getByLabel('Заголовок секции').inputValue(), 'Проверка правок')
  await click('Отменить правку')
  await click('Модель слева')
  await canvas.locator('[data-reverse=true] .pf-turn').first().waitFor()
  await click('Модель справа')
  const accent = page.getByLabel('Акцент', { exact: true })
  const original = await accent.inputValue()
  await accent.fill('#775544')
  await accent.press('Escape')
  assert.equal(await accent.inputValue(), original)
  await click('Палитра · Акцент')
  await page.getByLabel('HEX', { exact: true }).fill('#893523')
  await shot('inspector-color')
  assert.equal(
    await canvas
      .locator('.pf-shop-try .pf-primary')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgb(137, 53, 35)',
  )
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await accent.inputValue(), original)
  await click('Палитра · Акцент')
  await page.getByLabel('HEX', { exact: true }).fill('#773333')
  await click('Применить')
  assert.equal(await accent.inputValue(), '#773333')
  await click('Сбросить цвет · Акцент')
  assert.equal(await accent.inputValue(), original)
  await click('Стиль сайта')
  await page.getByLabel('Кнопки', { exact: true }).fill('#123456')
  await click('Блок')
  assert.equal(await accent.inputValue(), '#123456')
  await click('Отменить правку')
  assert.equal(await accent.inputValue(), original)
  await click('Телефон')
  await page.setViewportSize({ width: 360, height: 780 })
  await page.locator('.pf-stage').evaluate((el) => el.scrollIntoView())
  await shot('inspector-mobile')
  await click('Палитра · Текст')
  await shot('inspector-mobile-color')
  await page.getByRole('dialog').getByRole('button', { name: 'Отмена', exact: true }).click()
  await page.setViewportSize({ width: 1440, height: 940 })
  await canvas.getByRole('button', { name: 'Изменить блок 2 · Каталог' }).click()
  assert.equal(await page.getByLabel('Заголовок секции').inputValue(), a.draft.blocks[1].title)
  await click('Копировать блок')
  await click('Скрыть блок')
  await canvas.locator('.pf-concealed').waitFor()
  await click('Показать блок')
  await click('Поднять блок')
  await click('Удалить блок')
  await click('Компьютер')
  await canvas.getByRole('button', { name: 'Изменить блок 1 · Первый экран' }).click()
  await click('По центру')
  await page.locator('.pf-actions-editor summary').click()
  await click('Добавить вторую кнопку')
  await page.getByLabel('Показать кнопку').uncheck()
  await page.getByLabel('Показать кнопку').check()
  assert.equal(await page.getByLabel('Вторая кнопка', { exact: true }).inputValue(), 'Смотреть каталог')
  await shot('editing')
  await page.getByLabel('Акцент', { exact: true }).fill('#653320')
  await page.getByLabel('Выделить вторую кнопку').check()
  await canvas.getByRole('button', { name: 'Фото на обложке' }).click()
  await shot('inspector-assets')
  await page
    .getByLabel('Файл с устройства')
    .setInputFiles({ name: 'wrong.txt', mimeType: 'text/plain', buffer: Buffer.from('test') })
  await page.getByText('Выберите PNG, JPEG или WebP.').waitFor()
  assert.equal(await page.getByLabel('Подтверждаю права').count(), 0)
  await click('Закрыть')
  assert.equal(await page.locator('.pf-hero-mode [aria-pressed=true]').innerText(), '3D')
  async function upload() {
    assert(await page.getByRole('button', { name: 'Загрузить и применить' }).isDisabled())
    await page.getByLabel('Подтверждаю права').check()
    const uploaded = page.waitForResponse(
      (r) => r.url().endsWith('/assets') && r.request().method() === 'POST',
    )
    await click('Загрузить и применить')
    assert.equal((await uploaded).status(), 200)
    await processAsset(f.db)
    await page.getByRole('dialog').first().waitFor({ state: 'hidden' })
  }
  await canvas
    .locator('[data-kind=hero] .pf-pick-block')
    .first()
    .evaluate(
      (el, bytes) => {
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File([new Uint8Array(bytes)], 'cover.webp', { type: 'image/webp' }))
        for (const type of ['dragover', 'drop'])
          el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }))
      },
      Array.from(readFileSync('public/interiors/forma-sand.webp')),
    )
  await page
    .getByRole('dialog', { name: 'Фото на обложке' })
    .getByText(/cover.webp/)
    .waitFor()
  await shot('inspector-drop')
  await click('Обрезать и изменить размер')
  await click('4:3')
  await page
    .getByRole('dialog', { name: 'Обрезка и размер' })
    .getByRole('button', { name: 'Закрыть' })
    .click()
  await upload()
  await canvas.locator('.pf-shop-hero img[src*="/media/"]').waitFor()
  await click('Изображение')
  await shot('file-grid')
  await click('cover.webp')
  await page.locator('.pf-file-preview img').evaluate((el) => (el as HTMLImageElement).decode())
  await shot('file-menu')
  const remove = page.getByRole('button', { name: 'Удалить из библиотеки' })
  assert(await remove.isDisabled())
  await click('Обрезать и изменить размер')
  await click('1:1')
  await page.getByLabel('Масштаб фото').fill('1.5')
  await page.getByLabel('Ширина, пикс.').fill('210')
  await page.getByLabel('Ширина, пикс.').press('Enter')
  assert.equal(await page.getByLabel('Высота, пикс.').inputValue(), '210')
  const frame = page.locator('.pf-crop-frame')
  const before = await frame.locator('img').evaluate((el) => el.style.left)
  await frame.press('ArrowLeft')
  assert.notEqual(await frame.locator('img').evaluate((el) => el.style.left), before)
  await shot('crop-edit')
  await page.setViewportSize({ width: 360, height: 740 })
  await shot('crop-edit-mobile')
  await page.setViewportSize({ width: 1440, height: 940 })
  await click('Применить обрезку')
  await page.getByText(/cover-crop.webp/).waitFor()
  await upload()
  await click('Изображение')
  await click('cover-crop.webp')
  await page.getByText(/210 × 210 пикс/).waitFor()
  await click('Убрать из макета')
  assert.equal(await canvas.locator('.pf-shop-hero img').count(), 0)
  await remove.click()
  await click('Отмена')
  await remove.click()
  await click('Удалить навсегда')
  await page.getByText('Файл удалён.').waitFor()
  await page.getByRole('button', { name: 'cover-crop.webp' }).waitFor({ state: 'hidden' })
  assert.equal(
    f.db.value("SELECT COUNT(*) FROM assets WHERE company=? AND name='cover-crop.webp'", a.id),
    0,
  )
  await click('cover.webp')
  await click('В архив')
  await page.getByText(/Файл в архиве/).waitFor()
  await click('Архив')
  await click('cover.webp')
  await click('Вернуть в библиотеку')
  await page.getByText('Файл снова в библиотеке.').waitFor()
  await click('cover.webp')
  await click('Использовать')
  await canvas.locator('.pf-shop-hero img[src*="/media/"]').waitFor()
  await page.getByLabel('Затемнение фона, %').fill('64')
  assert.equal(
    await canvas
      .locator('[data-kind=hero]')
      .first()
      .evaluate((el) => el.style.getPropertyValue('--shade')),
    '0.64',
  )
  await shot('inspector-photo')
  const link = page.getByLabel('Внешняя ссылка для кнопки')
  await link.fill('example.com/order')
  await link.press('Enter')
  assert.equal(await link.inputValue(), 'https://example.com/order')
  await link.fill('http://')
  await link.press('Escape')
  assert.equal(await link.inputValue(), 'https://example.com/order')
  await link.fill('')
  await click('Видео')
  await click('Видео MP4')
  await page
    .getByLabel('Файл с устройства')
    .setInputFiles({ name: 'cover.mp4', mimeType: 'video/mp4', buffer: testMovie() })
  await upload()
  await canvas.locator('.pf-shop-hero video').waitFor()
  await click('Видео MP4')
  await click('cover.mp4')
  await page.locator('.pf-file-preview video').waitFor()
  await click('Убрать из макета')
  assert(await remove.isEnabled())
  await click('Использовать')
  await canvas.locator('.pf-shop-hero video').waitFor()
  await click('Выбрать кадр из видео')
  await click('Взять этот кадр')
  await page.getByText(/poster-.*jpg/).waitFor()
  await upload()
  await page.getByText('Отделки в ролике', { exact: false }).first().click()
  await click('Добавить кадр')
  await click('Добавить кадр')
  assert.equal(await page.getByLabel('Время, с').first().inputValue(), '0')
  await page.getByRole('button', { name: 'Убрать кадр' }).first().click()
  assert.equal(await page.getByLabel('Время, с').first().inputValue(), '0')
  await click('Убрать кадр')
  await canvas.getByRole('button', { name: 'Добавить после блока 1' }).click()
  await click('Частые вопросы')
  await click('Добавить · Аккордеон')
  const removeCard = page.getByRole('button', { name: 'Удалить карточку' })
  assert.equal(await removeCard.count(), 3)
  await removeCard.last().click()
  await removeCard.last().click()
  await page.getByLabel('Вопрос', { exact: true }).fill('Как сделать заказ?')
  await page.getByLabel('Ответ', { exact: true }).fill('Сохраните проект и отправьте его на расчёт.')
  await click('Копировать карточку')
  await page.getByLabel('Вопрос', { exact: true }).fill('Есть ли доставка?')
  await page.getByRole('button', { name: 'Поднять карточку' }).last().click()
  assert.equal(await page.getByLabel('Вопрос', { exact: true }).inputValue(), 'Есть ли доставка?')
  await page.getByRole('button', { name: 'Опустить карточку' }).first().click()
  await page.getByRole('button', { name: 'Удалить карточку' }).last().click()
  assert.equal(await page.getByLabel('Вопрос', { exact: true }).inputValue(), 'Как сделать заказ?')
  await page.getByText('Черновик сохранён').waitFor()
  assert.notEqual((await a.site()).blocks[0].title, 'Мебель для вашего дома')
  await shot('site-builder')
  await page.setViewportSize({ width: 360, height: 740 })
  await shot('site-builder-360')
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.reload()
  await canvas.locator('.pf-shop-hero video').waitFor()
  await click('Предпросмотр')
  const preview = page.frameLocator('iframe[title="Предпросмотр сайта"]')
  await preview.getByRole('heading', { name: 'Мебель для вашего дома' }).waitFor()
  await preview.locator('video').waitFor()
  assert.equal(
    await preview
      .locator('h1')
      .first()
      .evaluate((el) => getComputedStyle(el).textAlign),
    'center',
  )
  const cta = preview.locator('.pf-shop-hero a.pf-primary')
  assert.equal(await cta.innerText(), 'Смотреть каталог')
  assert.equal(await cta.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(101, 51, 32)')
  await cta.click()
  await preview.locator('[data-kind=catalog]').waitFor()
  await page.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).click()
  await click('Опубликовать')
  await (await import('./review-browser')).reviewPrices(page)
  await page.getByText('Состояние сайта обновлено').waitFor()
  assert.equal((await a.site()).blocks[0].title, 'Мебель для вашего дома')
  const result = await a.site()
  assert.equal(result.blocks[0].mode, 'video')
  assert.equal(result.blocks[1].kind, 'faq')
  assert.equal(result.blocks[1].layout, 'classic')
  assert.equal(result.blocks[0].second?.target, 'catalog')
  await click('Подключение')
  assert.equal(
    await page.locator('.pf-address a').last().getAttribute('href'),
    origin + '/s/' + a.slug + '/edit',
  )
  await click('Редактор в iframe')
  const parent = 'https://embed.example.test'
  await page.getByLabel('Адрес сайта для встраивания').fill(parent)
  await click('Разрешить в черновике')
  await page.getByText('Дождитесь публикации', { exact: false }).first().waitFor()
  await click('К публикации')
  await click('Опубликовать')
  await (await import('./review-browser')).reviewPrices(page)
  await page.getByText('Состояние сайта обновлено').waitFor()
  await click('Подключение')
  await click('Редактор в iframe')
  await page.getByLabel('Что открыть').selectOption({ index: 1 })
  const html = await page.getByLabel('Фрагмент HTML').inputValue()
  await shot('domains')
  assert(html.includes('data-forma') && html.includes('item=' + a.draft.products[0].id))
  const res = await page.request.get(origin + '/s/' + a.slug + '/embed')
  assert(res.headers()['content-security-policy'].includes("frame-ancestors 'self' " + parent))
  assert(
    !(await page.request.get(origin + '/s/' + a.slug + '/edit'))
      .headers()
      ['content-security-policy'].includes(parent),
  )
  const consumer = await embedOnHost(f, browser, errors, origin, parent, html)
  await consumer
    .getByText('Конфигуратор подключён')
    .waitFor()
    .catch(async (e) => {
      console.log(
        consumer.frames().map((r) => r.url()),
        (await consumer.locator('body').innerText()).slice(0, 250),
      )
      await consumer.screenshot({ path: root + '/failed-widget.png' })
      throw e
    })
  await consumer.frameLocator('iframe').getByRole('button', { name: 'Пропустить', exact: true }).click()
  await consumer
    .frameLocator('iframe')
    .getByRole('button', { name: 'Добавить в комнату', exact: true })
    .waitFor()
  await consumer.screenshot({ path: root + '/widget.png' })
  assert.equal(f.db.value('SELECT count(*) FROM connections'), 1)
  assert.equal((await consumer.context().cookies()).length, 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS page builder, private mobile preview, publish and opt-in widget on a separate origin without cookies',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(0, 940), errors)
  await page.screenshot({ path: root + '/failed-site.png' })
  throw e
} finally {
  await browser.close()
  await f.close()
}
