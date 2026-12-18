import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium, type Page } from 'playwright'
import { platform, secret } from './platform-fixture'
import { saleReady } from './requests'

const origin = 'http://127.0.0.1:3197'
const root = 'artifacts/interface/' + (process.env.SNAPSHOT === 'before' ? 'before' : 'current')
mkdirSync(root, { recursive: true })
const f = await platform(':memory:', origin)
const shop = await f.company(1)
await f.company(2)
const op = await f.owner()
await f.client().call(shop.shop + '/submit', await saleReady(f, shop, '+79114441116'))
await f.app.listen({ host: '127.0.0.1', port: 3197 })
const browser = await chromium.launch({ channel: process.env.CHROME || 'chrome' })
const problems: string[] = []
let n = 0
async function surface() {
  const p = await browser.newPage({ viewport: { width: 1440, height: 940 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(7500)
  p.on('pageerror', (err) => problems.push(err.message))
  return p
}
async function inspect(p: Page, name: string, full = false) {
  await p.evaluate(() => document.fonts.ready)
  for (const [w, h] of [
    [1440, 940],
    [320, 640],
    [360, 780],
    [740, 360],
    [768, 1024],
    [1068, 730],
    [1280, 720],
    [1840, 1016],
  ]) {
    await p.setViewportSize({ width: w, height: h })
    const issues = await p.evaluate(() => {
      const bad: string[] = []
      if (document.documentElement.scrollWidth > innerWidth) bad.push('document')
      for (const el of document.querySelectorAll<HTMLElement>(
        '.pf-card,.pf-metric,.pf-field,.pf-toolbar,.pf-top,.pf-main,.pf-segments,.pf-item,button,h1,h2,.pf-row,.pf-alert',
      )) {
        if (!el.clientWidth || el.closest('details:not([open])')) continue
        if (el.scrollWidth > el.clientWidth + 3 && getComputedStyle(el).overflowX === 'visible')
          bad.push((el.className || el.tagName) + ' ' + el.innerText.slice(0, 22))
      }
      return bad
    })
    if (issues.length) problems.push(name + ' ' + w + ' ' + issues.join('/'))
    if (
      w === 1440 ||
      w === 360 ||
      (full && w === 1840) ||
      name === 'business' ||
      name === 'register' ||
      name === 'shop'
    )
      await p.screenshot({ path: root + '/' + name + '-' + w + '.png', fullPage: full })
    n++
  }
}
try {
  const startup = await surface()
  let visits = 0
  startup.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === startup.mainFrame()) visits++
  })
  // A transient chunk failure must recover, a persistent failure must stop after one retry.
  await startup.route('**/assets/Office-*.js', (route) => {
    return route.abort()
  })
  await startup.goto(origin + '/app', { waitUntil: 'commit' })
  await startup.getByText('Не удалось загрузить файлы страницы.', { exact: false }).waitFor()
  assert.equal(visits, 2)
  await startup.unroute('**/assets/Office-*.js')
  await startup.getByRole('button', { name: 'Повторить' }).click()
  await startup.getByLabel('Электронная почта').waitFor()
  visits = 0
  await startup.route('**/assets/Office-*.js', (route) =>
    visits === 1 ? route.abort() : route.continue(),
  )
  await startup.goto(origin + '/app?tab=site', { waitUntil: 'commit' })
  await startup.getByLabel('Электронная почта').waitFor()
  assert.equal(visits, 2)
  assert(startup.url().endsWith('/app?tab=site'))
  await startup.close()
  const p = await surface()
  // A stylesheet injected after the document loads used to prevent both logins.
  // Allow the styles declared by app.html and reject any later CSS chunk, regardless of its name.
  const styles = new Set<string>()
  const shell = await (await p.request.get(origin + '/app')).text()
  for (const [, href] of shell.matchAll(/<link[^>]*href="([^"]+\.css)"/g)) {
    styles.add(new URL(href, origin).href)
  }
  assert(styles.size)
  const lateStyles: string[] = []
  await p.route('**/assets/*.css', (route) => {
    const url = route.request().url()
    if (styles.has(url)) return route.continue()
    lateStyles.push(url)
    return route.abort()
  })
  for (const [path, name] of [
    ['/business', 'business'],
    ['/app?register=1', 'register'],
    ['/app', 'login'],
    ['/control', 'operator'],
    ['/data', 'data'],
    ['/s/' + shop.slug + '/privacy', 'privacy'],
    ['/s/' + shop.slug + '/form', 'simple'],
    ['/s/' + shop.slug, 'shop'],
  ]) {
    await p.goto(origin + path)
    if (name === 'business') await p.getByRole('button', { name: 'Обучение', exact: true }).click()
    if (name === 'business' || name === 'register')
      await p.getByRole('button', { name: 'Пропустить' }).click()
    await p.locator('h1,h2').first().waitFor()
    if (name === 'shop')
      await p.locator('.pf-shop-try strong').first().filter({ hasText: '₽' }).waitFor()
    await inspect(p, name, true)
    const click = async (name: string) => p.getByRole('button', { name, exact: true }).click()
    if (name === 'business') {
      const scene = p.locator('.pf-cover img.current')
      assert.equal(await scene.evaluate((el) => getComputedStyle(el).transitionDuration), '0s')
      await p.emulateMedia({ reducedMotion: 'no-preference' })
      assert((await scene.evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration))) > 0)
      for (const label of ['Ясень', 'Графит', 'Песок', 'Орех', 'План', 'Наполнение', 'Комната']) {
        await click(label)
        assert.equal(
          await p.getByRole('button', { name: label, exact: true }).getAttribute('aria-pressed'),
          'true',
        )
      }
      await p.evaluate(() =>
        Promise.all(document.getAnimations().map((anim) => anim.finished.catch(() => {}))),
      )
      assert.equal(await scene.getAttribute('src'), '/interiors/forma-walnut.webp')
      assert.equal(await scene.evaluate((el) => getComputedStyle(el).opacity), '1')
      await p.emulateMedia({ reducedMotion: 'reduce' })
      await p.getByRole('link', { name: 'Тариф', exact: true }).click()
      assert(p.url().endsWith('#pricing'))
    }
    if (name === 'simple') {
      const field = p.getByLabel('Секции', { exact: true })
      const original = await field.inputValue()
      await field.fill('')
      assert.equal(await field.inputValue(), '')
      await field.blur()
      assert.equal(await field.inputValue(), original)
      await field.fill('')
      await field.pressSequentially('2')
      assert.equal(await field.inputValue(), '2')
    }
    if (name === 'shop') {
      await p.setViewportSize({ width: 360, height: 740 })
      const menu = p.locator('.pf-shop-menu')
      await menu.click()
      assert.equal(await menu.getAttribute('aria-expanded'), 'true')
      await p.locator('#shop-menu a:focus').waitFor()
      await p.keyboard.press('Escape')
      assert.equal(await menu.getAttribute('aria-expanded'), 'false')
    }
    if (name === 'register') {
      await p.setViewportSize({ width: 360, height: 740 })
      for (const doc of ['Условия тарифа', 'Текст согласия', 'Политика обработки данных']) {
        const opener = p.getByRole('button', { name: doc })
        await opener.click()
        await p.getByRole('dialog').waitFor()
        await p.keyboard.press('Escape')
        await p.getByRole('dialog').waitFor({ state: 'hidden' })
        assert(await opener.evaluate((el) => document.activeElement === el))
      }
      const password = p.getByLabel('Пароль', { exact: true })
      const y = async () => (await p.locator('.pf-switch').boundingBox())!.y
      const start = await y()
      await password.fill('example password')
      await click('Показать пароль')
      assert.equal(await password.getAttribute('type'), 'text')
      await click('Вход')
      assert.equal(await password.getAttribute('type'), 'password')
      assert.equal(await password.inputValue(), '')
      assert(!p.url().includes('register'))
      assert.equal(await y(), start)
      await click('Регистрация')
      assert(p.url().includes('register=1'))
    }
    if (name === 'operator' || name === 'login') {
      const field = p.getByLabel('Электронная почта')
      await field.pressSequentially('test@example.test')
      await field.press('ArrowLeft')
      await field.press('Backspace')
      assert.equal(await field.inputValue(), 'test@example.tet')
      assert(await field.evaluate((input) => document.activeElement === input))
      await p.getByLabel('Пароль', { exact: true }).pressSequentially('sample-password')
      if (name === 'operator') await p.getByLabel('Код из приложения').pressSequentially('123456')
      assert.equal(await p.locator('.pf-access-title').count(), 1)
      assert.equal(await p.locator('.pf-access h1').count(), 1)
    }
    if (name === 'login') {
      // Chrome paints autofill on the input only. It must cover the entire field up to its border.
      const session = await p.context().newCDPSession(p)
      await session.send('DOM.enable')
      await session.send('CSS.enable')
      const { root } = await session.send('DOM.getDocument')
      const { nodeIds } = await session.send('DOM.querySelectorAll', {
        nodeId: root.nodeId,
        selector: '.pf-access input',
      })
      assert.equal(nodeIds.length, 2)
      for (const nodeId of nodeIds) {
        await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['autofill'] })
      }
      const filled = p.locator('.pf-access input:autofill')
      assert.equal(await filled.count(), 2)
      for (const input of await filled.all()) {
        // Forcing :autofill alone does not render Chrome's pre-interaction preview.
        // Check the native control font and the painted size in both focus states.
        const typography = () =>
          input.evaluate((el) => {
            const style = getComputedStyle(el)
            const reference = document.createElement('span')
            reference.style.font = '-webkit-small-control'
            document.body.append(reference)
            const native = getComputedStyle(reference).fontSize
            reference.remove()
            return {
              native: style.fontSize === native,
              size: Math.round(parseFloat(style.fontSize) * Number(style.zoom)),
              family: style.fontFamily,
            }
          })
        await input.blur()
        const idle = await typography()
        assert.deepEqual(idle, { native: true, size: 16, family: 'sans-serif' })
        await input.focus()
        assert.deepEqual(await typography(), idle)
        assert(
          await input.evaluate((el: HTMLInputElement) => {
            const box = el.parentElement!
            const label = el.labels?.[0]
            const rect = el.getBoundingClientRect()
            return (
              label &&
              label.getBoundingClientRect().bottom < box.getBoundingClientRect().top &&
              Math.round(rect.height) === box.clientHeight &&
              Math.round(rect.width) === box.clientWidth
            )
          }),
        )
      }
      await session.detach()
      const field = p.getByLabel('Электронная почта')
      await field.fill('incorrect')
      await field.blur()
      await p.locator('.pf-field-error').waitFor()
      assert.equal(await field.getAttribute('aria-invalid'), 'true')
      await field.fill('user@example.test')
      assert.equal(await p.locator('.pf-field-error').count(), 0)

      await p.getByRole('button', { name: 'Не помню пароль' }).click()
      await inspect(p, 'reset')
    }
  }
  assert.deepEqual(lateStyles, [])
  await p.goto(origin + '/app')
  await p.getByLabel('Электронная почта').fill(shop.email)
  await p.getByLabel('Пароль', { exact: true }).fill(secret)
  await p.getByRole('button', { name: 'Войти', exact: true }).click()
  await p.locator('.pf-side').waitFor()
  await p.getByRole('button', { name: 'Пропустить' }).click()
  await p.goto(origin + '/app?create=1')
  await p.getByRole('button', { name: 'Пропустить' }).click()
  await p.getByText('Начало работы').waitFor()
  await inspect(p, 'start')
  f.tick()
  const login = op.login()
  await p.goto(origin + '/control')
  await p.getByLabel('Электронная почта').fill(login.email)
  await p.getByLabel('Пароль', { exact: true }).fill(secret)
  await p.getByLabel('Код из приложения').fill(login.code)
  await p.getByRole('button', { name: 'Войти', exact: true }).click()
  await p.locator('.pf-side').waitFor()
  await p.setViewportSize({ width: 1440, height: 940 })
  let release!: () => void
  const pause = new Promise<void>((resolve) => {
    release = resolve
  })
  await p.route(
    '**/api/control',
    async (route) => {
      await pause
      await route.continue()
    },
    { times: 1 },
  )
  await p.goto(origin + '/control')
  const skeleton = p.locator('.pf-skeleton[data-view=dashboard]')
  await skeleton.locator('.sk-bars').waitFor()
  assert.equal(
    await skeleton
      .locator('i')
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
    'none',
  )
  await p.screenshot({ path: root + '/loading-dashboard.png' })
  release()
  await p.locator('.pf-headlines').waitFor()
  assert.equal(await skeleton.count(), 0)
  const slider = p.locator('.pf-trend input')
  await slider.press('ArrowLeft')
  assert.equal(await slider.inputValue(), '28')
  await p.locator('.pf-breakdown button').filter({ hasText: 'Тест' }).click()
  assert.equal(await p.getByLabel('Этап', { exact: true }).inputValue(), 'status-trial')
  for (const [path, tabs] of [
    [
      '/app?company=' + shop.id + '&tab=',
      'home setup catalog media site domains leads analytics connections billing services team privacy account',
    ],
    [
      '/control?tab=',
      'dashboard companies disputes production finance policy ops access companies&id=' + shop.id,
    ],
  ]) {
    for (const tab of tabs.split(' ')) {
      await p.goto(origin + path + tab, { waitUntil: 'load' })
      await p.locator('.pf-top h1').waitFor()
      await p.locator('.pf-main .pf-skeleton').first().waitFor({ state: 'hidden' })
      await p.locator('.pf-main :is(.pf-card,.pf-metric,.pf-segments,.pf-list)').first().waitFor()
      const name = path.startsWith('/control')
        ? 'crm-' + (tab.includes('&') ? 'detail' : tab)
        : 'app-' + tab
      await inspect(p, name)
      if (tab === 'catalog' || tab === 'policy') {
        if (tab === 'catalog') await p.getByText('Прайс материалов, фурнитуры и работ').click()
        const field = p.getByLabel(tab === 'catalog' ? 'Доставка, ₽' : 'За месяц, ₽', { exact: true })
        const original = await field.inputValue()
        await field.fill('')
        assert.equal(await field.inputValue(), '')
        await field.pressSequentially('215')
        await field.press('ArrowLeft')
        await field.press('Backspace')
        assert.equal(await field.inputValue(), '25')
        assert(await field.evaluate((e) => document.activeElement === e))
        await field.fill(original)
        await field.blur()
        if (tab === 'catalog') await p.getByText('Черновик сохранён', { exact: true }).first().waitFor()
      }
      if (tab === 'dashboard' || tab === 'home') {
        await p.setViewportSize({ width: 360, height: 740 })
        await p.getByRole('button', { name: 'Все разделы' }).click()
        const dlg = p.getByRole('dialog')
        await dlg.waitFor()
        assert.equal(await dlg.locator('button[aria-current=page]').count(), 1)
        await dlg.screenshot({ path: root + '/' + name + '-menu.png' })
        const target = tab === 'dashboard' ? 'Финансы' : 'Мой аккаунт'
        await dlg.getByRole('button', { name: target }).click()
        await p.getByRole('heading', { name: target, exact: true }).first().waitFor()
        assert.equal(await dlg.count(), 0)
      }
    }
  }
  console.log('Checked', n, 'viewports')
  if (problems.length) console.log(problems.join('\n'))
  assert.equal(problems.length, 0)
} finally {
  await browser.close()
  await f.close()
}
