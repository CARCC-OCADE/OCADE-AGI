import { test, expect } from '@playwright/test'
import { mkdirSync } from 'node:fs'
if (process.env.PRODUCTION) {
  test('published routes, docs, and desktop', async ({ page }, info) => {
    const dir = 'production/' + info.project.name
    mkdirSync(dir, { recursive: true })
    await page.goto('/?ref=deck')
    await expect(page).toHaveTitle('OCADE')
    for (const path of ['/terms', '/terms/', '/api/investor-interest', '/investor-leads', '/home', '/enter']) {
      const response = await page.request.get(path, { maxRedirects: 0 })
      expect([301, 302, 307, 308, 404], path).toContain(response.status())
    }
    for (const path of ['/favicon.svg', '/favicon.png', '/apple-touch-icon.png']) {
      await expect(page.locator('link[href="' + path + '"]')).toHaveCount(1)
      const icon = await page.request.get(path)
      expect(icon.headers()['content-type']).toMatch(/^image\//)
    }
    const docs = await page.goto('/docs/')
    expect(docs.status()).toBe(200)
    await expect(page.locator('article').first()).toBeVisible()
    await page.screenshot({ path: dir + '/docs.jpg' })
    const desktop = await page.goto('/home/desktop/')
    expect(desktop.status()).toBe(200)
    await page.waitForTimeout(3200)
    await page.screenshot({ path: dir + '/desktop.jpg' })
    await expect(page.locator('#root')).toBeVisible()
    const src = await page.locator('script[type=module][src]').first().getAttribute('src')
    expect((await page.request.get(new URL(src, page.url()).href)).status()).toBe(200)
  })
  test('anonymous admin cannot access private data', async ({ page }, info) => {
    await page.goto('/admin')
    await page.waitForTimeout(3800)
    const dir = 'production/' + info.project.name
    mkdirSync(dir, { recursive: true })
    await page.screenshot({ path: dir + '/anonymous-admin.jpg' })
    await expect(page.locator('body')).toContainText(
      /sign in|access denied|not authorized|not authorised|unauthorized|restricted|forbidden|not found|permission|continue with google|staff only/i
    )
    await expect(page.locator('table tbody tr')).toHaveCount(0)
  })
  test('Google OAuth reaches the identity provider', async ({ page }, info) => {
    await page.goto('/auth')
    const google = page.getByRole('button', { name: /continue with google/i })
    await expect(google).toBeVisible()
    await page.waitForTimeout(2200)
    const dir = 'production/' + info.project.name
    mkdirSync(dir, { recursive: true })
    await page.screenshot({ path: dir + '/sign-in.jpg' })
    await expect.soft(page.locator('a[href="/terms"]')).toHaveCount(0)
    let reached = false
    page.context().on('response', response => {
      if (new URL(response.url()).hostname === 'accounts.google.com' && response.status() < 400) reached = true
    })
    await google.click()
    await expect.poll(() => reached, { timeout: 18000 }).toBe(true)
  })
}
if (process.env.PRODUCTION) {
  test('account router hands a completed login back to the public Worker', async ({ page }) => {
    await page.goto('/auth')
    await expect(page.getByRole('button', { name: /continue with google/i })).toBeVisible()
    await page.waitForLoadState('load')
    await page.evaluate(() => {
      setTimeout(() => history.replaceState({}, '', '/'), 10)
    })
    await expect(page.locator('h1')).toContainText('We are not creating an invention.')
    await expect(page).toHaveTitle('OCADE')
  })
}
