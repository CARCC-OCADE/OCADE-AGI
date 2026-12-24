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
  // The only form is the waitlist under the hero.
  await expect(page.locator('form')).toHaveCount(1)
  await expect(page.locator('#origin form#waitlist')).toBeVisible()
  await expect(page.locator('#waitlist .count')).toBeHidden()
  await expect(page).toHaveTitle('OCADE by CARCC – Research towards AGI')
  await expect(page.locator('.art')).not.toContainText('HAANS')
  await expect(page.locator('.meter')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(/₹|crore|lakh|million|\$\s?\d/i)
  // Research stage: no product screenshots, the app is a Preview, and "AI" is not used as a label.
  await expect(page.locator('#proof, .shots')).toHaveCount(0)
  await expect(page.locator('main')).not.toContainText(/\bAI\b/)
  expect(await page.content()).not.toContain('gmail.com</')
  await expect(page.locator('#careers, a[href*="careers@"]')).toHaveCount(0)
  await expect(page.locator('footer a[href="mailto:hello@ocade.in"]')).toHaveCount(1)
  for (const path of ['/terms', '/privacy', '/cookies', '/acceptable-use', '/disclaimer'])
    await expect(page.locator(`footer a[href="${path}"]`)).toHaveCount(1)
  // The scroll hint is for large screens; on phones the form fills the first screen and nothing may cover it.
  if (info.project.name.endsWith('mobile')) {
    await expect(page.locator('.cue')).toBeHidden()
    const join = page.getByRole('button', { name: 'Join the waitlist' })
    await join.scrollIntoViewIfNeeded()
    expect(await join.evaluate(b => {
      const r = b.getBoundingClientRect()
      return [0.15, 0.5, 0.85].every(x => b.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2)))
    })).toBe(true)
  } else {
    await expect(page.locator('.cue')).toHaveText('Scroll down to continue')
    await expect(page.locator('.cue')).toBeInViewport()
  }
  await expect(page.getByRole('link', { name: 'Try OCADE Preview' }).first()).toHaveAttribute('href', '/app')
  const chapters = page.locator('main section')
  await expect(chapters).toHaveCount(13)
  // One quiet invitation: the header leads to it, and it opens a short draft in the visitor's own mail app.
  await expect(page.locator('body')).not.toContainText(/pre-seed|deck|raising|round funds|capital priorities/i)
  await expect(page.locator('a[href*="mail.google.com"]')).toHaveCount(0)
  await expect(page.locator('header').getByRole('link', { name: 'Invest' })).toHaveAttribute('href', '#invest')
  await expect(page.locator('#invest a')).toHaveCount(1)
  const mail = new URL(await page.locator('#invest').getByRole('link', { name: 'Email us' }).getAttribute('href'))
  expect(mail.protocol + mail.pathname).toBe('mailto:invest@ocade.in')
  expect(mail.searchParams.get('subject')).toBe('Investing in OCADE')
  expect(mail.searchParams.get('body')).toBe('Hello OCADE team,\r\n\r\n')
  await expect(page.locator('#address')).toHaveText('invest@ocade.in')
  await expect(page.locator('#safety h3')).toHaveText(['Protect', 'Test', 'Release'])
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
      await chapter.evaluate(el => [...el.querySelectorAll('.cards li')].every(li => li.scrollHeight <= li.clientHeight + 1)),
      id + ' cards fit their text'
    ).toBeTruthy()
    if (browserName === 'chromium' || id === 'origin') {
      await page.screenshot({ path: dir + '/' + id + '.jpg', quality: 90 })
    }
  }
  // Header links land on their sections below the sticky header.
  for (const [name, id] of [['Research', 'research'], ['Roadmap', 'roadmap'], ['Team', 'team'], ['Invest', 'invest']]) {
    if (!(await page.locator('header nav').isVisible())) break
    await page.locator('header').getByRole('link', { name }).click()
    await expect(page).toHaveURL(new RegExp('#' + id + '$'))
    await expect(page.locator('#' + id)).toBeInViewport()
  }
  const button = page.locator('.end > a[href="/app"]')
  await page.route('**/app', route => route.fulfill({ contentType: 'text/html', body: '<title>app</title>' }))
  await button.press('Enter') // focus and key together: the jump to #team may still take the focus
  await expect(page).toHaveURL(/\/app$/)
})

test('the header leads into the app wherever no larger button does, and to Invest', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  const way = page.locator('header').getByRole('link', { name: 'Try OCADE' })
  // The first screen says what OCADE does and holds both ways to start, each big enough for a thumb.
  await expect(page.locator('.sub')).toContainText('Ask a question, hand over a file or set a task')
  for (const button of [page.getByRole('link', { name: 'Try OCADE Preview' }).first(), page.getByRole('button', { name: 'Install app' })]) {
    await expect(button).toBeInViewport({ ratio: 1 })
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44)
  }
  await expect(way).toBeHidden()
  await page.locator('#research').evaluate(el => el.scrollIntoView({ behavior: 'instant' }))
  await expect(way).toBeInViewport({ ratio: 1 })
  await expect(way).toHaveAttribute('href', '/app')
  await page.locator('header').getByRole('link', { name: 'Invest' }).click()
  await expect(page).toHaveURL(/#invest$/)
  await expect(page.locator('#email')).toBeInViewport({ ratio: 1 })
})

test('the example task plays from request to file, and the challenges turn into responses', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  const seen = locator => expect.poll(() => locator.evaluate(el => Number(getComputedStyle(el).opacity)))
  const to = (id, part) => page.locator(id).evaluate((el, part) => scrollTo({ top: el.offsetTop + part * (el.offsetHeight - innerHeight), behavior: 'instant' }), part)
  await seen(page.locator('.done')).toBe(0)
  await to('#today', 1)
  await seen(page.locator('.done')).toBe(1)
  await expect(page.locator('.ask p')).toHaveText('Turn my lab notes into a one-page report.')
  const turned = () => page.locator('#response li').evaluateAll(all => all.map(li => new DOMMatrix(getComputedStyle(li).transform).m11 > 0.99))
  expect(await turned()).toEqual(Array(8).fill(false))
  await to('#response', 1)
  await expect.poll(turned).toEqual(Array(8).fill(true))
  await expect(page.locator('#response .frame')).toHaveCSS('opacity', '1')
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
  await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab') // Safari reaches links with Option+Tab
  await expect(page.locator('.skip')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#origin')).toBeInViewport()
  await expect(page.locator('canvas,.pinned,.tour')).toHaveCount(0)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  await expect(page.locator('.art')).toHaveCSS('background-image', /world(-960)?\.(avif|webp)/)
  // The studio artwork is lazy: it loads only as the reader approaches it.
  await expect(page.locator('.room')).toHaveCSS('background-image', 'none')
  await page.locator('#studio').scrollIntoViewIfNeeded()
  await expect(page.locator('.room')).toHaveCSS('background-image', /studio(-960)?\.(avif|webp)/)
  await expect(page.locator('#response li')).toHaveCount(8)
  if (browserName === 'chromium') {
    await context.grantPermissions(['clipboard-write', 'clipboard-read'])
    await page.locator('#copy').click()
    await expect(page.locator('output')).toHaveText('Copied')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('invest@ocade.in')
  }
})

test('waitlist: one request per click, friendly errors, count only above 500', async ({ page }) => {
  let posts = 0
  let count = 120
  await page.route('**/api/waitlist', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { count } })
    posts++
    const body = route.request().postDataJSON()
    expect(body.website).toBe('')
    expect(body.elapsed).toBeGreaterThan(0)
    await new Promise(r => setTimeout(r, 300))
    if (body.email === 'busy@example.com') return route.fulfill({ status: 429, json: { error: 'limited' } })
    return route.fulfill({ json: { status: 'ok' } })
  })
  await page.goto('/')
  const form = page.locator('#waitlist')
  await expect(form.locator('.count')).toBeHidden()
  await form.getByRole('button', { name: 'Join the waitlist' }).click()
  await expect(form.locator('.status')).toHaveText('Enter a valid email address.')
  expect(posts).toBe(0)
  await form.getByLabel('Join the waitlist').fill('investor@example.com')
  await page.waitForTimeout(1600)
  const button = form.getByRole('button', { name: 'Join the waitlist' })
  // A double click sends one request: the button is disabled while the first is in flight.
  await button.dblclick()
  await expect(form.locator('.status')).toHaveText("You're on the list. We'll email you when there's news.")
  expect(posts).toBe(1)
  await expect(form.getByLabel('Join the waitlist')).toHaveValue('')
  await form.getByLabel('Join the waitlist').fill('busy@example.com')
  await button.click()
  await expect(form.locator('.status')).toHaveText('Too many sign-ups from this network. Try again later.')
  // The browser logs the refused request itself; that is the expected answer here.
  page.errorsSeen.splice(0, Infinity, ...page.errorsSeen.filter(text => !/\b429\b/.test(text)))
  count = 1234
  await page.reload()
  await expect(page.locator('#waitlist .count')).toHaveText('1,234 people are on the waitlist.')
})

test('auto-scroll plays the page, and any input hands it back', async ({ page }, info) => {
  await page.goto('/')
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  const tour = page.locator('.tour')
  const top = () => page.evaluate(() => scrollY)
  // It starts by itself on the untouched first screen, and says so.
  await expect(tour).toHaveAccessibleName('Pause auto-scroll', { timeout: 25000 })
  await expect.poll(top, { timeout: 15000 }).toBeGreaterThan(60)
  if (info.project.name.endsWith('mobile')) await page.touchscreen.tap(20, 300)
  else await page.mouse.wheel(0, 40)
  await expect(tour).toHaveAccessibleName('Start auto-scroll')
  await page.waitForTimeout(900)
  const rest = await top()
  await page.waitForTimeout(700)
  expect(Math.abs((await top()) - rest)).toBeLessThan(2)
  // The button resumes from here; a jump the visitor makes stops it again.
  await page.evaluate(() => scrollTo({ top: innerHeight * 2, behavior: 'instant' }))
  await tour.click()
  await expect.poll(top).toBeGreaterThan(await page.evaluate(() => innerHeight * 2 + 20))
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await expect(tour).toHaveAccessibleName('Replay from the top')
})

test('the 3D world draws behind the chapters and follows the roadmap planets', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium' || info.project.name.endsWith('mobile'), 'needs the software WebGL2 of headless Chromium')
  await page.goto('/')
  await page.mouse.move(700, 300)
  await expect(page.locator('.sky canvas')).toHaveCount(1, { timeout: 60000 })
  await page.locator('#roadmap .orb').nth(1).evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.waitForTimeout(2500)
  const box = await page.locator('#roadmap .orb').nth(1).boundingBox()
  const shot = await page.screenshot({ clip: { x: box.x + box.width * 0.3, y: box.y + box.height * 0.3, width: box.width * 0.4, height: box.height * 0.4 } })
  const { default: sharp } = await import('sharp')
  const { channels } = await sharp(shot).stats()
  // The second planet is violet: the drawn sphere sits exactly where the page reserved its place.
  expect(channels[2].mean).toBeGreaterThan(channels[1].mean + 15)
  expect(channels[2].mean).toBeGreaterThan(70)
})

test('the OCADE scene is drawn in characters by the 3D world, and in plain text without it', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium' || info.project.name.endsWith('mobile'), 'needs the software WebGL2 of headless Chromium')
  await page.goto('/')
  await page.evaluate(() => {
    const s = document.querySelector('#signal')
    scrollTo({ top: s.offsetTop + (s.offsetHeight - innerHeight) / 2, behavior: 'instant' })
  })
  await expect(page.locator('.signal')).toBeVisible()
  await page.mouse.move(700, 300)
  await expect(page.locator('body')).toHaveClass(/world/, { timeout: 60000 })
  await expect(page.locator('.signal')).toBeHidden()
  await page.waitForTimeout(6000)
  // The word is the brightest thing on the dark page, in its middle.
  const { default: sharp } = await import('sharp')
  const { channels } = await sharp(await page.screenshot({ clip: { x: 330, y: 260, width: 720, height: 360 } })).stats()
  expect(channels[0].max).toBeGreaterThan(200)
  expect(channels[0].mean).toBeGreaterThan(45)
})
