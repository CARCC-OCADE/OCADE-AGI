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
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  await expect(page.locator('input, form')).toHaveCount(0)
  await expect(page).toHaveTitle('OCADE')
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'OCADE')
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    'OCADE by CARCC: research toward AGI, ASI and AGSI.'
  )
  await expect(page.locator('a[href="/privacy"]')).toHaveCount(1)
  await expect(page.locator('footer a[href="/privacy"]')).toBeVisible()
  await expect(page.locator('body')).not.toContainText(/\bterms\b/i)
  await expect(page.locator('a[href*="/terms"]')).toHaveCount(0)
  await expect(page.locator('.cue')).toHaveText('Scroll down to continue to OCADE')
  await expect(page.locator('.cue')).toBeInViewport()
  const chapters = page.locator('main section')
  await expect(chapters).toHaveCount(11)
  const mail = new URL(await page.locator('#email').getAttribute('href'))
  expect(mail.protocol).toBe('mailto:')
  expect(mail.pathname).toBe('caeracadane28@gmail.com')
  expect(mail.searchParams.get('subject')).toBe('OCADE investment interest')
  expect(mail.searchParams.get('body')).toBe(
    'Name: \r\nOrganisation: \r\nWhere I heard about OCADE: \r\nProposed investment amount: \r\nQuestions: \r\nPreferred meeting time: '
  )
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
    if (id === 'problem') await expect(page.locator('.cue')).toBeInViewport()
    if (id === 'research' || id === 'objectives') {
      await expect.soft(chapter.locator('h2')).toBeInViewport()
    }
    expect(
      await chapter.evaluate(el =>
        [...el.querySelectorAll('h1,h2,p,button,li')].every(node => node.scrollWidth <= innerWidth + 1)
      ),
      id
    ).toBeTruthy()
    if (browserName === 'chromium' || id === 'origin') {
      await page.screenshot({ path: dir + '/' + id + '.jpg', quality: 90 })
    }
  }
  await expect(page.locator('.cue')).toBeHidden()
  const button = page.getByRole('button', { name: 'Continue with OCADE' })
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
  await expect(page.locator('#invest')).toBeInViewport()
  await expect(page.locator('canvas,.pinned')).toHaveCount(0)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  await expect(page.locator('.art')).toHaveCSS('background-image', /world.webp/)
  await expect(page.locator('.room')).toHaveCSS('background-image', /studio.webp/)
  await expect(page.locator('#response li')).toHaveCount(8)
  if (browserName === 'chromium') {
    await context.grantPermissions(['clipboard-write', 'clipboard-read'])
    await page.locator('#copy').click()
    await expect(page.locator('output')).toHaveText('Email copied')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('caeracadane28@gmail.com')
  }
})
