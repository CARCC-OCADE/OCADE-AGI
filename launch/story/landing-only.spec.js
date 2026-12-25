import { test, expect } from '@playwright/test'

// Runs against a build made with LANDING_ONLY=1: nobody gets past the landing page.
test.skip(process.env.LANDING_ONLY !== '1', 'for the landing-only build')

test('the landing page offers no way into the app, and the mail goes to the founder', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toBeVisible()
  const links = await page.locator('a').evaluateAll(list => list.map(a => a.getAttribute('href')))
  expect(links.filter(h => !/^(#|\/#|\/$|mailto:|https:\/\/(mail\.google\.com|www\.gartner\.com|www\.wipo\.int|pib\.gov\.in|web-assets\.bcg\.com|niti\.gov\.in|www\.tatasteel\.com)\/|\/(terms|privacy|cookies|acceptable-use|disclaimer|what-leaves)$)/.test(h))).toEqual([])
  await expect(page.locator('#install')).toHaveCount(0)
  await expect(page.getByText(/Try OCADE|Install app/)).toHaveCount(0)
  await expect(page.locator('link[rel=manifest]')).toHaveCount(0)
  expect(await page.locator('#email').getAttribute('href')).toMatch(/^https:\/\/mail\.google\.com\/mail\/\?view=cm&fs=1&to=haans%40ocade\.in&su=/)
  await expect(page.locator('#address')).toHaveText('haans@ocade.in')
})
test('every other address leads to the landing page', async ({ request }) => {
  for (const path of ['/app', '/app/', '/app.js', '/app.css', '/docs/', '/docs/user-guide', '/desktop', '/chat', '/login', '/auth', '/auth/callback?code=x', '/s/abcdefghijklmnopqrstuv', '/canvas',
    '/manifest.webmanifest', '/admin', '/download/windows', '/install.sh', '/offline/model', '/compare', '/portal.js', '/%61pp']) {
    const r = await request.get(path, { maxRedirects: 0 })
    expect([path, r.status(), r.headers().location]).toEqual([path, 302, '/'])
  }
  for (const path of ['/app', '/mcp', '/auth']) expect((await request.post(path, { data: '{}' })).status()).toBe(404)
  for (const path of ['/privacy', '/terms', '/robots.txt', '/favicon.svg']) expect((await request.get(path, { maxRedirects: 0 })).status()).toBe(200)
})
test('a browser that used the app is brought to the landing page and keeps what the person made', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'service workers are blocked in this engine here')
  await page.goto('/')
  await page.evaluate(async () => {
    localStorage.setItem('ocade.v2.x.convos', '[]')
    await (await caches.open('ocade-shell-old')).put('/app', new Response('old app'))
    await navigator.serviceWorker.register('/sw.js')
  })
  await expect.poll(() => page.evaluate(async () => [(await caches.keys()).length, (await navigator.serviceWorker.getRegistrations()).length, localStorage.getItem('ocade.v2.x.convos')]).catch(() => null), { timeout: 10000 }).toEqual([0, 0, '[]'])
})
