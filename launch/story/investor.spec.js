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
  await page.keyboard.press('Shift') // ends the opening
  await expect(page.locator('.opening')).toHaveCount(0)
  // The only form is the waitlist under the hero.
  await expect(page.locator('form')).toHaveCount(1)
  await expect(page.locator('#origin form#waitlist')).toBeVisible()
  await expect(page.locator('#waitlist .count')).toBeHidden()
  await expect(page).toHaveTitle('OCADE by CARCC – Research towards AGI')
  await expect(page.locator('.art')).not.toContainText('HAANS')
  await expect(page.locator('.meter')).toHaveCount(0)
  // Money is named only where the market is described, and each figure links to who published it.
  for (const section of await page.locator('main section:not(#market, #answers)').all()) await expect(section).not.toContainText(/₹|crore|lakh|\$\s?\d/i)
  await expect(page.locator('#market .figures li')).toHaveCount(4)
  await expect(page.locator('#market .figures a[href^="https://"]')).toHaveCount(4)
  await expect(page.locator('#market .figures .chart')).toHaveCount(4)
  await expect(page.locator('#now .events li')).toHaveCount(8)
  // The previews show the idea in pictures, not in code.
  await expect(page.locator('.live .source')).toHaveCount(0)
  await expect(page.locator('.live .bar')).toHaveText([/Pre-AGI preview/, /Pre-ASI preview/, /Pre-AGSI preview/])
  await expect(page.locator('a[href$=".pdf"], .signature')).toHaveCount(0)
  // Research stage: nothing here shows or sells an agent, and there is no way into the app.
  await expect(page.locator('#proof, .shots')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(/\bagents?\b|OCADE Preview|Try OCADE|Install app/i)
  await expect(page.locator('a[href^="/app"], a[href^="/docs"], #today, link[rel=manifest]')).toHaveCount(0)
  expect(await page.content()).not.toContain('gmail.com</')
  await expect(page.locator('#careers, a[href*="careers@"]')).toHaveCount(0)
  await expect(page.locator('footer a[href="mailto:haans@ocade.in"]')).toHaveCount(1)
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
  const chapters = page.locator('main section')
  await expect(chapters).toHaveCount(18)
  // One quiet invitation: the header leads to it, and it opens a short draft in the visitor's own mail app.
  expect(await chapters.evaluateAll(all => all.map(s => s.id))).toEqual(['origin', 'signal', 'market', 'now', 'problem', 'response', 'roadmap', 'agi', 'asi', 'agsi', 'universe', 'research', 'milestones', 'safety', 'team', 'studio', 'answers', 'invest'])
  await expect(page.locator('#team h3')).toHaveText(['Haans Antoni', 'Chief Technology Officer (CTO)', 'CFO-designate', 'Research Scientist', 'Machine Learning Engineer', 'Full-Stack Engineer', 'Product Manager', 'UI/UX Designer'])
  await expect(page.locator('body')).not.toContainText(/pre-seed|deck|raising|round funds|capital priorities|guarantee/i)
  await expect(page.locator('a[href*="mail.google.com"]')).toHaveCount(0)
  await expect(page.locator('header').getByRole('link', { name: 'Invest' })).toHaveAttribute('href', '#invest')
  await expect(page.locator('#invest a[href^="mailto:"]')).toHaveCount(2)
  const mail = new URL(await page.locator('#invest').getByRole('link', { name: 'Write to the founder' }).getAttribute('href'))
  expect(mail.protocol + mail.pathname).toBe('mailto:haans@ocade.in')
  expect(mail.searchParams.get('subject')).toBe('Investing in OCADE')
  expect(mail.searchParams.get('body')).toMatch(/^Hello Haans,\r\n\r\nI read about OCADE/)
  await expect(page.locator('#address')).toHaveText('haans@ocade.in')
  await expect(page.locator('#safety h3')).toHaveText(['Protect', 'Test', 'Release'])
  const og = await page.request.get('/investor-assets/preview.jpg')
  expect(og.headers()['content-type']).toBe('image/jpeg')
  const dir = (process.env.PRODUCTION ? 'production/' : 'evidence/') + info.project.name
  mkdirSync(dir, { recursive: true })
  await page.keyboard.press('Shift') // any key: the page must not start to play while it is measured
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
  for (const [name, id] of [['Market', 'market'], ['Vision', 'roadmap'], ['Research', 'research'], ['Team', 'team'], ['Invest', 'invest']]) {
    if (!(await page.locator('header nav').isVisible())) break
    await page.locator('header').getByRole('link', { name }).click()
    await expect(page).toHaveURL(new RegExp('#' + id + '$'))
    await expect(page.locator('#' + id)).toBeInViewport()
  }
})

test('the programs for AGI, ASI and AGSI really run, and the challenges turn into responses', async ({ page }) => {
  test.setTimeout(100000)
  await page.goto('/')
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  const to = (id, part) => page.locator(id).evaluate((el, part) => scrollTo({ top: el.offsetTop + part * (el.offsetHeight - innerHeight), behavior: 'instant' }), part)
  const said = { agi: /hit/i, asi: /[\d,]+ changes tried, route [1-9]\d?\.\d% shorter/, agsi: /This is (the pendulum|Kepler’s third law|free fall)\. New measurements: 9\d\.\d% match/ }
  for (const [id, text] of Object.entries(said)) {
    await page.locator(`#${id} .screen`).evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await expect(page.locator(`#${id} .said`)).toHaveText(text, { timeout: 25000 })
    await expect(page.locator(`#${id} figcaption`)).toContainText('not OCADE itself')
  }
  const turned = () => page.locator('#response li').evaluateAll(all => all.map(li => new DOMMatrix(getComputedStyle(li).transform).m11 > 0.99))
  await to('#problem', 0)
  await expect.poll(turned).toEqual(Array(8).fill(false))
  await to('#response', 1)
  await expect.poll(turned).toEqual(Array(8).fill(true))
  await expect(page.locator('#response .frame')).toHaveCSS('opacity', '1')
})

test('the questions of an investor open one at a time, also by keyboard', async ({ page }) => {
  await page.goto('/')
  const open = page.locator('.faq details[open]')
  await expect(page.locator('.faq summary')).toHaveCount(6)
  await expect(open.locator('summary')).toHaveText('Why now?')
  await page.locator('.faq summary', { hasText: 'What could go wrong?' }).press('Enter')
  await expect(open.locator('summary')).toHaveText('What could go wrong?')
})

test('nothing covers the last cards of the team', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  const card = page.locator('#team .person').last()
  await card.evaluate(el => scrollBy({ top: el.getBoundingClientRect().bottom - innerHeight + 90, behavior: 'instant' }))
  await page.waitForTimeout(1200)
  expect(await card.locator('p').evaluate(p => {
    const r = p.getBoundingClientRect()
    const order = el => [...document.elementsFromPoint(r.left + 20, r.top + r.height / 2)].indexOf(el)
    const room = document.querySelector('.room'), pointer = room.style.pointerEvents
    room.style.pointerEvents = 'auto' // so that it is found if it lies there
    const on = order(p), over = order(room)
    room.style.pointerEvents = pointer
    return on >= 0 && (over < 0 || over > on)
  })).toBe(true)
})

test('the page comes in other colours', async ({ page }) => {
  const accent = () => page.locator('#market .value').first().evaluate(el => getComputedStyle(el).color)
  await page.goto('/')
  expect(await accent()).toBe('rgb(146, 252, 213)')
  for (const colour of ['ocean', 'violet', 'gold']) {
    await page.goto('/?color=' + colour)
    await expect.poll(accent).not.toBe('rgb(146, 252, 213)')
  }
  await page.goto('/?color=constructor')
  expect(await accent()).toBe('rgb(146, 252, 213)')
})

test('a visitor invents a law, and the program finds it by watching and foresees what happens', async ({ page }) => {
  test.setTimeout(110000)
  await page.goto('/')
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  await page.keyboard.press('Shift')
  await page.locator('#universe .lab').evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const said = page.locator('#universe .said')
  await expect(said).toHaveText(/worked out \d+% of the law/, { timeout: 40000 })
  await expect(said).toHaveText(/It foresaw a universe/, { timeout: 40000 })
  const fresh = /Looking for the law|worked out \d+% of the law/
  const law = page.locator('#universe button[data-law]').first()
  await law.focus()
  await page.keyboard.press('Enter')
  await expect(said).toHaveText(fresh)
  await expect(said).toHaveText(/It foresaw a universe/, { timeout: 40000 })
  // Drawing another law on the pad starts it again.
  const pad = page.locator('#universe .pad')
  await pad.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const box = await pad.boundingBox()
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.7, { steps: 5 })
  await page.mouse.up()
  await expect(said).toHaveText(fresh)
})

test('the opening ends by itself or at a key, and plays once in a visit', async ({ page, context }) => {
  const opening = page.locator('.opening')
  await page.goto('/')
  await expect(opening).toHaveCount(0, { timeout: 15000 })
  await expect(page.locator('h1')).toBeVisible()
  await page.reload()
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  await expect(opening).toHaveCount(0, { timeout: 1500 })
  // A new visit, ended by a key.
  const second = await context.newPage()
  await second.goto('/')
  await expect(second.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  await second.keyboard.press('Shift')
  await expect(second.locator('.opening')).toHaveCount(0, { timeout: 4000 })
})

test('sound waits for the first input, and switching it off is remembered', async ({ page }) => {
  await page.addInitScript(() => {
    window.made = 0
    for (const name of ['AudioContext', 'webkitAudioContext']) {
      const Real = window[name]
      if (Real) window[name] = class extends Real { constructor(...a) { super(...a); window.made++ } }
    }
  })
  await page.goto('/')
  const sound = page.locator('header #sound')
  await expect(sound).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  expect(await page.evaluate(() => window.made)).toBe(0)
  await page.keyboard.press('Shift')
  await expect.poll(() => page.evaluate(() => window.made)).toBe(1)
  await expect(page.locator('.opening')).toHaveCount(0)
  await sound.click()
  await expect(sound).toHaveAttribute('aria-pressed', 'false')
  await expect(sound).toHaveAccessibleName('Turn sound on')
  await page.reload()
  await expect(sound).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  await page.keyboard.press('Shift')
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => window.made)).toBe(0)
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
  await expect(page.locator('.opening')).toBeHidden()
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
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('haans@ocade.in')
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
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'ready', { timeout: 15000 })
  await page.keyboard.press('Shift') // ends the opening
  await expect(page.locator('.opening')).toHaveCount(0)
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
