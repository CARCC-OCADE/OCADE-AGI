// Phone or PC menus on the real page, including a phone in "Desktop site" mode.
import { test, expect, devices } from '@playwright/test'

const DESKTOP_UA = devices['Desktop Chrome'].userAgent
const cases = [
  ['Android phone', devices['Pixel 7'], 'phone'],
  ['iPhone', devices['iPhone 15'], 'phone'],
  ['phone in desktop-site mode', { ...devices['Pixel 7'], userAgent: DESKTOP_UA }, 'phone'],
  ['desktop', devices['Desktop Chrome'], 'pc']
]
const MENU = { phone: ['remote', 'phone'], pc: ['computers', 'tasks'] }

for (const [name, device, kind] of cases) {
  test(name + ' gets the ' + kind + ' menu', async ({ browser, browserName }) => {
    test.skip(browserName === 'firefox' && device.isMobile, 'isMobile is not supported in Firefox')
    const { defaultBrowserType, ...options } = device
    const context = await browser.newContext(options)
    const page = await context.newPage()
    await page.goto('/app')
    await expect(page.locator('body')).toHaveAttribute('data-device', kind)
    const other = kind === 'phone' ? 'pc' : 'phone'
    for (const tab of MENU[kind]) await expect(page.locator(`[data-tab=${tab}]`)).toHaveJSProperty('hidden', false)
    for (const tab of MENU[other]) await expect(page.locator(`[data-tab=${tab}]`)).toHaveJSProperty('hidden', true)
    await context.close()
  })
}
