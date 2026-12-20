import { test, expect } from '@playwright/test'
import { mkdirSync } from 'node:fs'

test.beforeEach(async ({ page }) => {
  const errors = []
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('pageerror', error => errors.push(error.message))
  page.errorsSeen = errors
})
test.afterEach(async ({ page }) => {
  expect(page.errorsSeen).toEqual([])
})

test('investor chapters, email and launch notice', async ({ page, browserName }, info) => {
  await page.goto('/')
  // The whole headline is painted on load, both sentences.
  await expect(page.locator('h1')).toContainText('We are not creating an invention.')
  await expect(page.locator('h1 em')).toBeVisible()
  await expect(page.locator('h1 em')).toHaveText('We are creating an inventor.')
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  await expect(page.locator('input, form')).toHaveCount(0)
  await expect(page).toHaveTitle('OCADE by CARCC – Research towards AGI')
  await expect(page.locator('.art')).not.toContainText('HAANS')
  await expect(page.locator('.meter')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(/₹|crore|lakh|million|\$\s?\d/i)
  for (const path of ['/terms', '/privacy', '/cookies', '/acceptable-use', '/disclaimer'])
    await expect(page.locator(`footer a[href="${path}"]`)).toHaveCount(1)
  await expect(page.locator('.cue')).toHaveText('Scroll down to continue')
  await expect(page.locator('.cue')).toBeInViewport()
  await expect(page.getByRole('link', { name: 'Try OCADE' }).first()).toHaveAttribute('href', '/app')
  const chapters = page.locator('main section')
  await expect(chapters).toHaveCount(13)
  // Every investor link opens Gmail compose in a new tab; the alternative uses mailto with the same draft.
  const gmailLinks = page.locator('a[href^="https://mail.google.com/mail/"]')
  await expect(gmailLinks).toHaveCount(4)
  for (const link of await gmailLinks.all()) {
    await expect(link).toHaveAttribute('target', '_blank')
    const url = new URL(await link.getAttribute('href'))
    expect(url.searchParams.get('view')).toBe('cm')
    expect(url.searchParams.get('to')).toBe('caeracadane28@gmail.com')
    expect(url.searchParams.get('su')).toBe('Investment enquiry - OCADE')
    expect(url.searchParams.get('body')).toBe('Name:\nFirm:\nHow you heard about OCADE:\n')
  }
  const mail = new URL(await page.getByRole('link', { name: 'Use another email app' }).getAttribute('href'))
  expect(mail.protocol).toBe('mailto:')
  expect(mail.pathname).toBe('caeracadane28@gmail.com')
  expect(mail.searchParams.get('subject')).toBe('Investment enquiry - OCADE')
  expect(mail.searchParams.get('body')).toBe('Name:\nFirm:\nHow you heard about OCADE:\n')
  const og = await page.request.get('/investor-assets/preview.jpg')
  expect(og.headers()['content-type']).toBe('image/jpeg')
  const dir = (process.env.PRODUCTION ? 'production/' : 'evidence/') + info.project.name
  mkdirSync(dir, { recursive: true })
  for (const chapter of await chapters.all()) {
    const id = await chapter.getAttribute('id')
    await chapter.evaluate(el => {
      const pin = el.offsetHeight - el.firstElementChild.offsetHeight
      window.scrollTo({ top: el.offsetTop + (el.id === 'origin' ? 0 : pin * 0.6), behavior: 'instant' })
    })
    await page.waitForTimeout(id === 'origin' ? 3000 : 950)
    await expect(chapter).toBeInViewport()
    await expect.soft(chapter.locator('.inner')).toBeInViewport()
    const frame = chapter.locator('.frame')
    const bounds = await frame.boundingBox()
    expect.soft(Math.abs(bounds.y), id + ' frame must stay at the top').toBeLessThan(3)
    // The scroll hint is for the first screen only.
    if (id !== 'origin') await expect(page.locator('.cue')).toHaveCount(0)
    if (id === 'research' || id === 'roadmap') {
      await expect.soft(chapter.locator('h2')).toBeInViewport()
    }
    expect(
      await chapter.evaluate(el =>
        [...el.querySelectorAll('h1,h2,p,button,li')].every(node => node.scrollWidth <= innerWidth + 1)
      ),
      id
    ).toBeTruthy()
    // Card text stays inside its card.
    expect(
      await chapter.evaluate(el => [...el.querySelectorAll('.cards li, .tiles li, .shots li')].every(li => li.scrollHeight <= li.clientHeight + 1)),
      id + ' cards fit their text'
    ).toBeTruthy()
    if (browserName === 'chromium' || id === 'origin') {
      await page.screenshot({ path: dir + '/' + id + '.jpg', quality: 90 })
    }
  }
  // Header links land on their sections below the sticky header.
  for (const [name, id] of [['Research', 'research'], ['Roadmap', 'roadmap'], ['Team', 'team']]) {
    if (!(await page.locator('header nav').isVisible())) break
    await page.locator('header nav').getByRole('link', { name }).click()
    await expect(page).toHaveURL(new RegExp('#' + id + '$'))
    await expect(page.locator('#' + id)).toBeInViewport()
  }
  const button = page.locator('.end a[href="/app"]')
  await button.focus()
  await page.route('**/app', route => route.fulfill({ contentType: 'text/html', body: '<title>app</title>' }))
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/app$/)
})

test('launch notice still opens for the desktop updating link', async ({ page }) => {
  await page.goto('/?desktop=updating')
  await expect(page.getByRole('dialog')).toHaveText(/OCADE is being updated\. We'll be live soon\./)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page).toHaveURL('/')
})

test('static story and keyboard access', async ({ page, browserName, context }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.locator('.cue')).toBeHidden()
  await page.keyboard.press('Tab')
  await expect(page.locator('.skip')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#origin')).toBeInViewport()
  await expect(page.locator('canvas,.pinned')).toHaveCount(0)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  await expect(page.locator('.art')).toHaveCSS('background-image', /world(-960)?\.(avif|webp)/)
  // The studio artwork is lazy: it loads only as the reader approaches it.
  await expect(page.locator('.room')).toHaveCSS('background-image', 'none')
  await page.locator('#team').scrollIntoViewIfNeeded()
  await expect(page.locator('.room')).toHaveCSS('background-image', /studio(-960)?\.(avif|webp)/)
  await expect(page.locator('#response li')).toHaveCount(8)
  if (browserName === 'chromium') {
    await context.grantPermissions(['clipboard-write', 'clipboard-read'])
    await page.locator('#copy').click()
    await expect(page.locator('output')).toHaveText('Copied')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('caeracadane28@gmail.com')
  }
})
