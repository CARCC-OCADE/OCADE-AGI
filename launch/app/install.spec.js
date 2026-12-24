// A phone's first minute: ocade.in, Install app, the phone's own prompt, or on iPhone the steps with pictures.
import { test, expect } from '@playwright/test'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36'
/** What Chrome does when a page may be installed. */
const offer = page => page.evaluate(() => {
  const e = new Event('beforeinstallprompt')
  e.prompt = () => { globalThis.prompted = (globalThis.prompted || 0) + 1 }
  e.userChoice = Promise.resolve({ outcome: 'accepted' })
  dispatchEvent(e)
})
test.beforeEach(({}, info) => { test.skip(!info.project.name.endsWith('-desktop'), 'this file sets its own sizes') })

test.describe('Android', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, userAgent: ANDROID })
  test('one tap on the landing page opens the phone\'s own prompt', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('link[rel=manifest]')).toHaveAttribute('href', '/manifest.webmanifest')
    await offer(page)
    const button = page.getByRole('button', { name: 'Install app' })
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44)
    await expect(button).toBeInViewport({ ratio: 1 }) // seen without scrolling
    await button.tap()
    expect(await page.evaluate(() => globalThis.prompted)).toBe(1)
    await expect(page.locator('#waitlist .status')).toHaveText('OCADE is installed. Open it from your home screen.')
    await page.evaluate(() => dispatchEvent(new Event('appinstalled')))
    await expect(button).toBeHidden()
  })
  test('before Chrome is ready the steps show, and the prompt is offered as soon as it comes', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Install app' }).tap()
    const d = page.getByRole('dialog', { name: 'Add OCADE to this device' })
    await expect(d.getByRole('listitem')).toHaveCount(3)
    await expect(d.getByRole('button', { name: 'Install now' })).toBeHidden()
    await offer(page)
    await d.getByRole('button', { name: 'Install now' }).tap()
    await expect(d).toHaveCount(0)
    await expect(page.locator('#waitlist .status')).toContainText('OCADE is installed')
  })
})
test.describe('iPhone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, userAgent: IPHONE })
  for (const from of ['/', '/app']) test('the steps have pictures, on ' + from, async ({ page }) => {
    await page.goto(from) // signed out: installing comes first, so the person signs in once, inside the app
    await page.getByRole('button', { name: 'Install app' }).tap()
    const d = page.getByRole('dialog', { name: 'Add OCADE to this device' })
    await expect(d.getByRole('listitem')).toHaveCount(3)
    await expect(d.locator('li svg')).toHaveCount(3)
    await expect(d).toContainText('Add to Home Screen')
    expect(await d.evaluate(n => n.scrollWidth <= n.clientWidth + 1 && n.getBoundingClientRect().right <= innerWidth)).toBe(true)
    await d.getByRole('button', { name: 'Close' }).tap()
    await expect(d).toHaveCount(0)
  })
})
test('inside the installed app there is nothing to install', async ({ page }) => {
  await page.addInitScript(() => { const real = matchMedia; globalThis.matchMedia = q => q === '(display-mode: standalone)' ? Object.assign(new EventTarget(), { matches: true, media: q }) : real(q) })
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Try OCADE Preview' }).first()).toBeVisible()
  await expect(page.locator('#install')).toBeHidden()
})
