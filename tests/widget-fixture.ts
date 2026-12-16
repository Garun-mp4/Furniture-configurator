import type { Browser } from 'playwright'
import type { Platform } from './platform-fixture'

export async function embedOnHost(
  f: Platform,
  browser: Browser,
  errors: string[],
  origin: string,
  parent: string,
  html: string,
) {
  const consumer = await browser.newPage({ viewport: { width: 1260, height: 860 } })
  consumer.setDefaultTimeout(14000)
  consumer.on('pageerror', (e) => errors.push(e.message))
  consumer.on('requestfailed', (r) => console.log('Network', r.url(), r.failure()?.errorText))
  // Route the production-shaped HTTPS origins in-process. Browsers block public-to-loopback frames.
  const source = 'https://forma.example.test'
  f.db.cfg.url = new URL(source)
  await consumer.context().route(source + '/**', async (route) => {
    const req = route.request(),
      u = new URL(req.url())
    const response = await f.app.inject({
      method: req.method() as 'GET' | 'POST',
      url: u.pathname + u.search,
      headers: { ...req.headers(), host: u.host },
      payload: req.postDataBuffer() ?? undefined,
    })
    await route.fulfill({
      status: response.statusCode,
      headers: Object.fromEntries(Object.entries(response.headers).map(([k, v]) => [k, String(v)])),
      body: response.rawPayload,
    })
  })
  await consumer.route(parent + '/**', (r) =>
    r.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html lang="ru"><body>' + html.replaceAll(origin, source) + '</body></html>',
    }),
  )
  await consumer.goto(parent + '/room')

  return consumer
}
