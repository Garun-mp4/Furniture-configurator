import assert from 'node:assert/strict'
import { chromium, type Locator } from 'playwright'
import { platform, secret } from './platform-fixture'

const origin = 'http://127.0.0.1:3235'
const f = await platform(':memory:', origin)
const shop = await f.company(1)
const owner = await f.owner()
await owner.renew()
await owner.call('control/manage', {
  company: shop.id,
  action: 'atelier',
  reason: 'Тест макетов',
  confirm: true,
})
await f.app.listen({ host: '127.0.0.1', port: 3235 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const p = await browser.newPage({ viewport: { width: 1600, height: 940 }, reducedMotion: 'reduce' })
p.setDefaultTimeout(7500)
const errors: string[] = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('response', (r) => {
  if (r.request().resourceType() === 'image' && !r.ok() && r.status() !== 304)
    errors.push(r.status() + ' ' + r.url())
})
const button = (name: string) => p.getByRole('button', { name, exact: true })
const canvas = p.frameLocator('iframe[title="Макет витрины"]')
const selected = canvas.locator('main>section[data-active=true]')
async function images(section: Locator) {
  await section.waitFor({ state: 'attached' })
  return section.locator('img').evaluateAll(async (nodes) =>
    Promise.all(
      nodes.map(async (node) => {
        const img = node as HTMLImageElement
        img.loading = 'eager'
        await img.decode()
        if (!img.naturalWidth) throw Error(img.src)
        return img.getAttribute('src')
      }),
    ),
  )
}
try {
  await p.goto(origin + '/app?company=' + shop.id + '&tab=site')
  await p.getByLabel('Электронная почта').fill(shop.email)
  await p.getByLabel('Пароль', { exact: true }).fill(secret)
  await button('Войти').click()
  const open = () => button('Добавить блок').click()
  await open()
  const categories = await p
    .locator('[data-choice]:not([data-choice=all])')
    .evaluateAll((nodes) => nodes.map((el) => el.getAttribute('aria-label')!))
  let total = 0
  for (const category of categories) {
    await button(category).click()
    const variants = await p
      .locator('.pf-choices button.pf-tile')
      .evaluateAll((nodes) => nodes.map((el) => el.getAttribute('aria-label')!))
    for (const name of variants) {
      const choice = button(name)
      await choice.scrollIntoViewIfNeeded()
      const mini = choice.frameLocator('iframe').locator('main>section')
      const expected = await images(mini)
      const content = 'h1,h2,h3,blockquote,summary,p'
      const copy = await mini.locator(content).allTextContents()
      const kind = await mini.getAttribute('data-kind')
      if (
        ['hero', 'catalog', 'categories', 'story', 'gallery', 'rooms', 'atelier', 'try'].includes(kind!)
      )
        assert(expected.length, name)
      if (kind === 'gallery') assert.equal(expected.length, 3)
      if (
        ['story', 'rooms', 'gallery', 'atelier'].includes(kind!) ||
        ['Добавить · Обложка журнала', 'Добавить · Панорама', 'Добавить · Разворот'].includes(name)
      )
        assert(
          expected.every((src) => src?.startsWith('/interiors/')),
          name,
        )
      await choice.click()
      if (await p.getByRole('dialog', { name: 'Товары для сцены' }).isVisible())
        await button('Применить').click()
      assert.equal(await selected.getAttribute('data-kind'), kind)
      if (kind === 'try' && (await selected.getAttribute('data-showcase')) === 'true') {
        await selected.locator('.trial canvas').waitFor({ state: 'attached' })
      } else assert.deepEqual(await images(selected), expected, name)
      assert.deepEqual(await selected.locator(content).allTextContents(), copy, name)
      if (name === 'Добавить · Обложка журнала' || name === 'Добавить · Главный проект')
        await p.screenshot({ path: 'artifacts/saas/template-' + kind + '.png' })
      const heading = selected.locator('h1,h2').first()
      if (await heading.count()) {
        await heading.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await heading.click({ force: true })
        const inline = canvas.getByLabel('Заголовок на макете')
        const newHeading = 'Пример ' + total
        await inline.fill(newHeading)
        await inline.press('Enter')
        assert.equal(await heading.innerText(), newHeading, name)
        assert.equal(await p.getByLabel('Заголовок секции').inputValue(), newHeading, name)
      }
      await button('Удалить блок').click()
      total++
      await open()
      if (name !== variants.at(-1)) await button(category).click()
    }
  }
  assert.equal(total, 50)
  await button('Закрыть').click()
  await canvas.getByRole('button', { name: 'Изменить блок 1 · Первый экран' }).click()
  await open()
  await button('Первый экран').click()
  await button('Добавить · Обложка журнала').click()
  const cover = canvas.locator('main>section').nth(1)
  assert.deepEqual(await images(cover), ['/interiors/living.webp'])
  await button('Изображение').click()
  await button('Убрать из макета').click()
  assert.deepEqual(await images(cover), [])
  await button('Изображение').click()
  await p.getByText('Фото из макетов', { exact: true }).click()
  await button('Кабинет').click()
  assert.deepEqual(await images(cover), ['/interiors/desk.webp'])
  await open()
  await button('Галерея').click()
  await button('Добавить · Главный проект').click()
  const gallery = ['/interiors/living.webp', '/interiors/desk.webp', '/interiors/sleep.webp']
  await p.getByText('Черновик сохранён', { exact: true }).first().waitFor()
  await p.reload()
  assert.deepEqual(await images(cover), ['/interiors/desk.webp'])
  assert.deepEqual(await images(canvas.locator('[data-kind=gallery]')), gallery)
  await button('Предпросмотр').click()
  const preview = p.frameLocator('iframe[title="Предпросмотр сайта"]')
  assert.deepEqual(await images(preview.locator('main>section').nth(1)), ['/interiors/desk.webp'])
  assert.deepEqual(await images(preview.locator('[data-kind=gallery]')), gallery)
  await p.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).click()
  p.once('dialog', (dialog) => dialog.accept())
  await button('Опубликовать').click()
  await (await import('./review-browser')).reviewPrices(p)
  await p.getByText('Состояние сайта обновлено').waitFor()
  await p.goto(origin + '/s/' + shop.slug)
  assert.deepEqual(await images(p.locator('main>section').nth(1)), ['/interiors/desk.webp'])
  assert.deepEqual(await images(p.locator('[data-kind=gallery]')), gallery)
  assert.deepEqual(errors, [])
  console.log('PASS', total, 'block thumbnails, insert, remove, replace, save, preview and publication')
} finally {
  await browser.close()
  await f.close()
}
