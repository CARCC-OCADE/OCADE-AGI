// Page-by-page, feature-by-feature audit of the live site with Playwright and Chrome DevTools (CDP):
// every public page and redirect, every link, console and page errors, failed requests, DevTools issues
// (CSP, mixed content, cookies, deprecations), mobile overflow, and the app's edge cases signed out and
// signed in. Findings are collected, not fail-fast, so one run lists everything; any finding fails the test.
import { test, expect } from '@playwright/test'
import { signInLink } from './session.mjs'

const ACCOUNT = Number(process.env.CI_AUDIT_ACCOUNT || 12)
const ORIGIN = 'https://ocade.in'
const PAGES = ['/', '/privacy', '/docs/', '/app', '/admin', '/ocade-jarvis']
const STATIC = { '/robots.txt': 200, '/sitemap.xml': 200, '/.well-known/security.txt': 200, '/favicon.ico': 200, '/manifest.webmanifest': 200, '/sw.js': 200, '/nope-not-a-page': 404 }
const REDIRECTS = { '/contact': '/#invest', '/home': '/', '/login': '/app', '/enter': '/app', '/desktop': '/app', '/app/': '/app', '/docs': '/docs/' }

const findings = []
// Set while the audit itself blocks a request (the Google sign-in redirect), whose failure is expected.
let quiet = false
const note = (where, what) => findings.push(`${where}: ${what}`)

// Console errors, page errors, failed requests and DevTools issues for one page.
async function watch(page, label) {
  const where = () => label + ' ' + new URL(page.url() || ORIGIN).pathname
  page.on('console', m => m.type() === 'error' && !quiet && note(where(), 'console error: ' + m.text().slice(0, 300)))
  page.on('pageerror', e => note(where(), 'page error: ' + e.message.slice(0, 300)))
  page.on('requestfailed', r => {
    const reason = r.failure()?.errorText || ''
    if (!quiet && !/ERR_ABORTED|cancelled|NS_BINDING_ABORTED/i.test(reason)) note(where(), `request failed: ${r.url()} ${reason}`)
  })
  page.on('response', r => {
    const url = new URL(r.url())
    if (url.origin === ORIGIN && r.status() >= 400 && !url.pathname.startsWith('/nope') && r.request().resourceType() !== 'document')
      note(where(), `HTTP ${r.status()} for ${url.pathname}`)
  })
  if (page.context().browser()?.browserType().name() === 'chromium') {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Audits.enable')
    cdp.on('Audits.issueAdded', ({ issue }) => {
      if (issue.code === 'GenericIssue' && JSON.stringify(issue.details).includes('FormLabelForNameError')) return note(where(), 'form field without a label')
      note(where(), 'DevTools issue: ' + issue.code + ' ' + JSON.stringify(issue.details).slice(0, 300))
    })
  }
}

// Each page in its own tab, so a crash is reported for that page and the audit carries on.
async function checkPage(context, label, path) {
  const page = await context.newPage()
  await watch(page, label)
  const response = await page.goto(path, { waitUntil: 'networkidle' }).catch(e => note(path, 'did not load: ' + e.message.split('\n')[0]))
  if (!response) return page.close().then(() => [])
  if (response.status() !== 200) note(path, 'status ' + response.status())
  if (!(await page.title()).trim()) note(path, 'no <title>')
  if (!(await page.locator('meta[name=viewport]').count())) note(path, 'no viewport meta')
  for (const img of await page.locator('img:not([alt])').all()) note(path, 'image without alt: ' + (await img.getAttribute('src')))
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  if (overflow > 2) note(path, `page is ${overflow}px wider than the screen`)
  const links = await page.locator('a[href]').evaluateAll(list => list.map(a => a.href))
  await page.close()
  return links
}

test('public pages, links, redirects and static files', async ({ context, request }, info) => {
  const links = new Set()
  for (const path of PAGES) for (const href of await checkPage(context, info.project.name, path)) links.add(href.split('#')[0])
  for (const href of links) {
    const url = new URL(href)
    if (!['http:', 'https:'].includes(url.protocol)) continue
    const reply = await request.get(href, { maxRedirects: url.origin === ORIGIN ? 5 : 0 }).catch(e => ({ status: () => 'error ' + e.message }))
    const status = reply.status()
    if (typeof status !== 'number' || status >= 400) note('link', `${href} -> ${status}`)
  }
  for (const [path, want] of Object.entries(STATIC)) {
    const status = (await request.get(path)).status()
    if (status !== want) note(path, `status ${status}, expected ${want}`)
  }
  for (const [path, want] of Object.entries(REDIRECTS)) {
    const reply = await request.get(path, { maxRedirects: 0 })
    const location = reply.headers().location || ''
    if (reply.status() < 300 || reply.status() >= 400 || !new URL(location, ORIGIN).href.startsWith(new URL(want, ORIGIN).href))
      note(path, `redirect ${reply.status()} to "${location}", expected ${want}`)
  }
  // The private model files never leak without a sign-in; unknown names are not found.
  if ((await request.get('/offline/model/LFM2.5-VL-450M-Q5_K_M.gguf')).status() !== 401) note('/offline/model', 'served without sign-in')
  if ((await request.get('/offline/model/x.gguf')).status() !== 404) note('/offline/model/x', 'unknown file not 404')
})

test('app signed out: sign-in screen edge cases', async ({ page, context }, info) => {
  await watch(page, info.project.name + ' signed-out')
  await page.goto('/app')
  await expect(page.locator('#login')).toBeVisible()
  // Empty and malformed emails are refused by the form itself; nothing is sent.
  const valid = v => page.locator('#email').fill(v).then(() => page.locator('#email').evaluate(e => e.checkValidity()))
  if (await valid('')) note('/app login', 'empty email accepted')
  if (await valid('not-an-email')) note('/app login', 'malformed email accepted')
  // A broken sign-in link must explain itself, not hang.
  quiet = true // the sign-in service rightly answers 403 to the fake token
  await page.goto('/app?type=magiclink&token_hash=not-a-real-token')
  await expect(page.locator('#login')).toBeVisible({ timeout: 30000 }).catch(() => note('/app bad link', 'sign-in screen did not come back'))
  await page.waitForLoadState('networkidle')
  quiet = false
  // Google sign-in starts a real OAuth redirect (stopped before leaving the site).
  quiet = true
  await page.route(/accounts\.google\.com|\/auth\/v1\/authorize/, route => route.abort())
  const authorize = page.waitForRequest(/\/auth\/v1\/authorize/, { timeout: 15000 }).catch(() => null)
  await page.locator('#google').click()
  if (!(await authorize)) note('/app login', 'Continue with Google did not start sign-in')
  await page.unroute(/accounts\.google\.com|\/auth\/v1\/authorize/)
  await page.goto('/app')
  quiet = false
  // Offline, the sign-in screen says there is no internet.
  await page.goto('/app')
  await context.setOffline(true)
  await expect(page.locator('#login-offline')).toContainText('No internet connection', { timeout: 10000 }).catch(() => note('/app login offline', 'no "No internet connection" banner'))
  await context.setOffline(false)
})

test('app signed in: every tab and its edge cases', async ({ page, context }, info) => {
  await watch(page, info.project.name + ' signed-in')
  page.on('dialog', d => d.dismiss())
  await page.goto(await signInLink(ACCOUNT))
  await expect(page.locator('#app')).toBeVisible({ timeout: 60000 })
  if (await page.locator('#setup-dialog').isVisible({ timeout: 10000 }).catch(() => false)) await page.locator('#setup-dialog').getByText('Not now').click()

  for (const tab of await page.locator('[data-tab]').evaluateAll(l => l.filter(t => !t.hidden).map(t => t.dataset.tab))) {
    await page.locator(`[data-tab=${tab}]`).click()
    if (!(await page.locator('#' + tab).isVisible())) note('tab ' + tab, 'panel not shown')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (overflow > 2) note('tab ' + tab, `${overflow}px wider than the screen`)
  }

  // Chat: an empty message sends nothing; Shift+Enter is a new line; the length cap holds.
  await page.locator('[data-tab=chat]').click()
  await page.locator('#prompt').fill('   ')
  await page.locator('#prompt').press('Enter')
  if (await page.locator('#messages .msg').count()) note('chat', 'blank message was sent')
  await page.locator('#prompt').fill('line one')
  await page.locator('#prompt').press('Shift+Enter')
  if ((await page.locator('#messages .msg').count()) || !(await page.locator('#prompt').inputValue()).includes('\n')) note('chat', 'Shift+Enter did not add a new line')
  await page.locator('#prompt').fill('x'.repeat(20050))
  if ((await page.locator('#prompt').inputValue()).length > 20000) note('chat', 'message longer than the cap')
  await page.locator('#prompt').fill('')

  // Computers: a pairing code opens and closes with Escape; tasks need a device.
  await page.locator('[data-tab=computers]').click()
  await page.locator('#computers [data-pair]').click()
  await expect(page.locator('#pair-code')).toHaveText(/^\s*\w{6,}\s*$/, { timeout: 15000 }).catch(() => note('computers', 'no pairing code shown'))
  await page.keyboard.press('Escape')
  if (await page.locator('#pair-dialog').isVisible()) note('computers', 'pairing dialog does not close with Escape')
  await page.locator('[data-tab=tasks]').click()
  await page.waitForTimeout(5000) // the device list refreshes every 4 s
  const send = page.locator('#tasks .task-form button')
  const devices = await page.locator('#tasks .task-form select option').count()
  if (!devices && (await send.isEnabled())) note('tasks', 'Send task enabled with no computer')

  // Settings: the view choice survives a reload; back and forward keep the app working.
  await page.locator('[data-tab=settings]').click()
  await page.locator('[name=view][value=phone]').click({ noWaitAfter: true })
  await expect(page.locator('body')).toHaveAttribute('data-device', 'phone', { timeout: 30000 }).catch(() => note('settings', 'phone view not applied'))
  await page.reload()
  if ((await page.locator('body').getAttribute('data-device')) !== 'phone') note('settings', 'phone view lost after reload')
  for (const tab of await page.locator('[data-tab]').evaluateAll(l => l.filter(t => !t.hidden).map(t => t.dataset.tab))) {
    await page.locator(`[data-tab=${tab}]`).click()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (overflow > 2) note('phone tab ' + tab, `${overflow}px wider than the screen`)
  }
  await page.locator('[data-tab=settings]').click()
  await page.locator('[name=view][value=auto]').click({ noWaitAfter: true })
  await page.waitForLoadState('load')
  await page.goto('/privacy')
  await page.goBack()
  await expect(page.locator('#app')).toBeVisible({ timeout: 30000 }).catch(() => note('back button', 'app did not come back'))

  // Offline while signed in: internet tabs say so, offline chat stays reachable.
  await context.setOffline(true)
  for (const tab of await page.locator('[data-tab]').evaluateAll(l => l.filter(t => !t.hidden && document.getElementById(t.dataset.tab).hasAttribute('data-online')).map(t => t.dataset.tab))) {
    await page.locator(`[data-tab=${tab}]`).click()
    if (!(await page.locator('#net-gate').isVisible()) || !(await page.locator('#net-gate').textContent()).includes('No internet connection')) note('offline ' + tab, 'no "No internet connection" message')
  }
  await page.locator('[data-tab=settings]').click()
  if (await page.locator('#settings-install').isVisible())
    await expect(page.locator('#settings-offline')).toContainText('No internet connection', { timeout: 10000 })
      .catch(() => note('offline settings', 'offline setup does not say "No internet connection"'))
  await context.setOffline(false)

  await page.locator('#sign-out').click()
  await expect(page).toHaveURL(/ocade\.in\/$/, { timeout: 30000 }).catch(() => note('sign out', 'did not return to the home page'))
})

test.afterAll(async ({}, info) => {
  console.log(`\n=== ${findings.length} findings (${info.project.name}) ===\n` + [...new Set(findings)].join('\n'))
  expect([...new Set(findings)]).toEqual([])
})
