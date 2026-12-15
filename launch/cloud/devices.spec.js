// Phone or PC layout on the real page, including a phone in "Desktop site" mode: body[data-device] comes from
// the hardware, a phone gets the sidebar as a drawer behind 'Open sidebar', a computer gets the sidebar itself.
import { test, expect, devices } from '@playwright/test'

const DESKTOP_UA = devices['Desktop Chrome'].userAgent
const cases = [
  ['Android phone', devices['Pixel 7'], 'phone'],
  ['iPhone', devices['iPhone 15'], 'phone'],
  ['phone in desktop-site mode', { ...devices['Pixel 7'], userAgent: DESKTOP_UA }, 'phone'],
  ['desktop', devices['Desktop Chrome'], 'pc']
]

for (const [name, device, kind] of cases) {
  test(name + ' gets the ' + kind + ' layout', async ({ browser, browserName }) => {
    test.skip(browserName === 'firefox' && device.isMobile, 'isMobile is not supported in Firefox')
    const { defaultBrowserType, ...options } = device
    const context = await browser.newContext(options)
    const page = await context.newPage()
    await page.goto('/app')
    await expect(page.locator('body')).toHaveAttribute('data-device', kind)
    // Signed out, the shell is hidden behind the sign-in screen; show it to check its layout without an account.
    await expect(page.locator('#login')).toBeVisible()
    await page.evaluate(() => {
      document.getElementById('login').hidden = true
      document.getElementById('app').hidden = false
    })
    const open = page.getByRole('button', { name: 'Open sidebar' })
    const nav = page.locator('[data-nav=control]')
    if (kind === 'phone') {
      await expect(open).toBeVisible()
      await expect(nav).toBeHidden()
      await open.click()
      await expect(nav).toBeVisible()
    } else {
      await expect(nav).toBeVisible()
      await expect(open).toBeHidden()
    }
    await context.close()
  })
}
