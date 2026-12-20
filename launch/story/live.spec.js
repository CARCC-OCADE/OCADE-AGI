import { test, expect } from '@playwright/test'
import { mkdirSync } from 'node:fs'
if (process.env.PRODUCTION) {
  test('published routes, docs, and desktop', async ({ page }, info) => {
    const dir = 'production/' + info.project.name
    mkdirSync(dir, { recursive: true })
    await page.goto('/?ref=deck')
    await expect(page).toHaveTitle('OCADE by CARCC – Research towards AGI')
    for (const path of ['/terms/', '/api/investor-interest', '/investor-leads', '/home', '/enter']) {
      const response = await page.request.get(path, { maxRedirects: 0 })
      expect([301, 302, 307, 308, 404], path).toContain(response.status())
    }
    for (const path of ['/terms', '/privacy']) expect((await page.request.get(path)).status(), path).toBe(200)
    for (const path of ['/favicon.svg', '/favicon.png', '/apple-touch-icon.png']) {
      await expect(page.locator('link[href="' + path + '"]')).toHaveCount(1)
      const icon = await page.request.get(path)
      expect(icon.headers()['content-type']).toMatch(/^image\//)
    }
    const docs = await page.goto('/docs/')
    expect(docs.status()).toBe(200)
    await expect(page.locator('article').first()).toBeVisible()
    await page.screenshot({ path: dir + '/docs.jpg' })
    // Until a hosted gateway serves the desktop bundle, desktop links open the web app.
    const desktop = await page.goto('/home/desktop/')
    expect(desktop.status()).toBe(200)
    await expect(page).toHaveURL(/\/app$/)
    await page.screenshot({ path: dir + '/desktop.jpg' })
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
    // Signing in links the Terms of Use and the Privacy Policy.
    await expect(page.locator('a[href="/terms"]').first()).toBeVisible()
    await expect(page.locator('a[href="/privacy"]').first()).toBeVisible()
    let reached = false
    page.context().on('response', response => {
      if (new URL(response.url()).hostname === 'accounts.google.com' && response.status() < 400) reached = true
    })
    await google.click()
    await expect.poll(() => reached, { timeout: 18000 }).toBe(true)
  })
}
if (process.env.PRODUCTION) {
  test('sign-in opens the web app and the landing page stays public', async ({ page }) => {
    await page.goto('/auth')
    await expect(page.getByRole('heading', { name: 'Sign in to OCADE' })).toBeVisible()
    await page.goto('/')
    await expect(page.locator('h1')).toContainText('We are not creating an invention.')
    await expect(page).toHaveTitle('OCADE by CARCC – Research towards AGI')
  })
}
