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
      if (JSON.stringify(issue.details).includes('chrome-error://')) return // the browser's own offline error page
      if (issue.code === 'GenericIssue' && JSON.stringify(issue.details).includes('FormLabelForNameError')) return note(where(), 'form field without a label')
      note(where(), 'DevTools issue: ' + issue.code + ' ' + JSON.stringify(issue.details).slice(0, 300))
    })
  }
}

// Each page in its own tab, so a crash is reported for that page and the audit carries on.
async function checkPage(context, label, path) {
  const page = await context.newPage()
  await watch(page, label)
  const response = await page.goto(path, { waitUntil: 'networkidle' }).catch(e => { note(path, 'did not load: ' + e.message.split('\n')[0]) })
  if (!response) return page.close().then(() => [])
  if (response.status() !== 200) note(path, 'status ' + response.status())
  // AppSec: transport, sniffing and framing protection on every page.
  const h = await response.allHeaders()
  if (!h['strict-transport-security']) note(path, 'no Strict-Transport-Security header')
  if (h['x-content-type-options'] !== 'nosniff') note(path, 'no X-Content-Type-Options: nosniff')
  if (!(h['content-security-policy'] || '').includes('frame-ancestors') && !h['x-frame-options']) note(path, 'page can be framed (clickjacking)')
  // Accessibility: language, a heading, and a name on every button and link.
  if (!(await page.locator('html[lang]').count())) note(path, 'no <html lang>')
  if (!(await page.locator('h1, h2').count())) note(path, 'no heading')
  for (const name of await page.locator('button:visible, a[href]:visible').evaluateAll(l => l.filter(e => !(e.innerText || e.getAttribute('aria-label') || e.title || e.querySelector('img[alt]:not([alt=""]), svg title')).trim?.()).map(e => e.outerHTML.slice(0, 80))))
    note(path, 'control without an accessible name: ' + name)
  // Performance: first byte and full load within budget, page weight bounded.
  const perf = await page.evaluate(() => {
    const [nav] = performance.getEntriesByType('navigation')
    const bytes = performance.getEntriesByType('resource').reduce((sum, r) => sum + (r.transferSize || 0), nav.transferSize || 0)
    return { ttfb: nav.responseStart, load: nav.loadEventEnd, bytes }
  })
  if (perf.ttfb > 2500) note(path, `slow first byte: ${Math.round(perf.ttfb)} ms`)
  if (perf.load > 8000) note(path, `slow load: ${Math.round(perf.load)} ms`)
  if (perf.bytes > 4e6) note(path, `heavy page: ${(perf.bytes / 1e6).toFixed(1)} MB`)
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

  // AI evaluation: a plain question gets the right answer; markup in a message stays text (no XSS).
  await page.locator('#prompt').fill('<img src=x onerror="window.__xss=1"> What is 17 + 25? Reply with only the number.')
  await page.locator('#prompt').press('Enter')
  await expect(page.locator('#messages .msg.assistant:not(.pending)').first()).toContainText('42', { timeout: 90000 }).catch(() => note('chat', 'no correct answer to 17 + 25'))
  if (await page.evaluate(() => window.__xss)) note('chat', 'message markup was executed (XSS)')
  if (!(await page.locator('#messages .msg.user').first().textContent()).includes('<img')) note('chat', 'message markup not shown as text')
  // Chaos: when the service fails or the network drops mid-question, the user is told and keeps the question.
  quiet = true // the failures below are made on purpose
  for (const [label, fail] of [['server error', r => r.fulfill({ status: 500, body: '{}' })], ['dropped connection', r => r.abort('connectionreset')]]) {
    await page.route(/functions\/v1\/ocade-app\/chat/, fail)
    await page.locator('#notice').evaluate(n => (n.textContent = ''))
    await page.locator('#prompt').fill('chaos ' + label)
    await page.locator('#prompt').press('Enter')
    await expect(page.locator('#messages .msg.pending')).toHaveCount(0, { timeout: 30000 }).catch(() => note('chat ' + label, '"Thinking…" left on screen'))
    await expect(page.locator('#notice')).not.toBeEmpty({ timeout: 5000 }).catch(() => note('chat ' + label, 'no message shown'))
    await expect(page.locator('#prompt')).toHaveValue('chaos ' + label, { timeout: 5000 }).catch(() => note('chat ' + label, 'the question was lost'))
    await page.unroute(/functions\/v1\/ocade-app\/chat/)
    await page.locator('#prompt').fill('')
  }
  quiet = false

  // The menu matches the device: a phone gets Remote PC and Phone control, a computer gets PC control.
  const phone = info.project.name.includes('phone')
  const menu = await page.locator('[data-tab]').evaluateAll(l => l.filter(t => !t.hidden).map(t => t.dataset.tab))
  const want = phone ? ['chat', 'offline', 'remote', 'phone', 'settings'] : ['chat', 'offline', 'computers', 'tasks', 'settings']
  if (menu.join() !== want.join()) note('menu', `shows ${menu.join(', ')}, expected ${want.join(', ')}`)

  // Pairing: a code opens and closes with Escape (on a phone, from Remote PC's setup).
  await page.locator(`[data-tab=${phone ? 'remote' : 'computers'}]`).click()
  if (phone) await page.locator('#remote summary').click()
  await page.locator(`#${phone ? 'remote' : 'computers'} [data-pair]`).click()
  await expect(page.locator('#pair-code')).toHaveText(/^\s*\w{6,}\s*$/, { timeout: 15000 }).catch(() => note('pairing', 'no pairing code shown'))
  await page.keyboard.press('Escape')
  if (await page.locator('#pair-dialog').isVisible()) note('pairing', 'pairing dialog does not close with Escape')
  // Every task form needs a device before it can send.
  await page.waitForTimeout(5000) // the device list refreshes every 4 s
  for (const tab of menu.filter(t => ['tasks', 'remote', 'phone'].includes(t))) {
    await page.locator(`[data-tab=${tab}]`).click()
    const devices = await page.locator(`#${tab} .task-form select option`).count()
    if (!devices && (await page.locator(`#${tab} .task-form button`).isEnabled())) note(tab, 'Send enabled with no device')
  }

  // AppSec / pentest: a normal account cannot use staff functions or act for another user.
  quiet = true // refusals are the expected answer
  const denied = await page.evaluate(async () => {
    const key = document.body.dataset.key
    const token = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith('-auth-token')))).access_token
    const call = (path, body) => fetch('https://sazhgaisyhkdbrooycdv.supabase.co/rest/v1/' + path, {
      method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(body)
    }).then(r => r.status)
    const other = '00000000-0000-4000-8000-000000000001'
    return {
      'grant unlimited': await call('rpc/ocade_grant_unlimited', { p_user: other, p_until: '2099-01-01T00:00:00Z', p_reason: 'audit' }),
      'grant staff': await call('rpc/ocade_staff_grant', { p_email: 'audit@example.com', p_role: 'owner', p_reason: 'audit' }),
      'pause service': await call('rpc/ocade_set_service_control', { control_key: 'chat', pause: true, change_reason: 'audit' }),
      'task for another user': await call('ocade_app_tasks', { goal: 'audit', user_id: other, device_id: other }),
      'task on a device not mine': await call('ocade_app_tasks', { goal: 'audit', user_id: JSON.parse(atob(token.split('.')[1])).sub, device_id: other })
    }
  })
  quiet = false
  for (const [what, status] of Object.entries(denied)) if (status < 400) note('pentest', `${what} was allowed (HTTP ${status})`)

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

test('security, resilience and release probes', async ({ page, request, context }, info) => {
  // AppSec: no secrets in what the browser downloads.
  await page.goto('/app')
  const scripts = await page.locator('script[src]').evaluateAll(l => l.map(s => s.src))
  for (const src of scripts) {
    const body = await (await request.get(src)).text()
    if (/sk_live_\w{16,}|sb_secret_[\w-]{16,}|AIza[\w-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY/.test(body)) note('secrets', 'secret-looking value in ' + src)
    for (const jwt of body.match(/eyJ[\w-]{10,}\.eyJ[\w-]+/g) || [])
      if (Buffer.from(jwt.split('.')[1], 'base64url').toString().includes('service_role')) note('secrets', 'service key in ' + src)
  }
  // Path traversal, wrong methods and open redirects are refused.
  for (const path of ['/offline/model/..%2f..%2fworker.mjs', '/offline/engine/..%2f..%2fworker.mjs', '/investor-assets/..%2fworker.mjs'])
    if ((await request.get(path)).status() === 200) note('traversal', path + ' answered 200')
  if ((await request.post('/', { data: 'x' })).status() < 400) note('methods', 'POST / accepted')
  for (const path of ['//evil.example/', '/%2F%2Fevil.example', '/\\evil.example']) {
    const location = (await request.get(ORIGIN + path, { maxRedirects: 0 })).headers().location || ''
    if (/evil\.example/.test(new URL(location || '/', ORIGIN).host)) note('open redirect', `${path} -> ${location}`)
  }
  // The API: no answers without sign-in or with a forged token; CORS only for ocade.in; CI sign-in needs CI.
  const fn = 'https://sazhgaisyhkdbrooycdv.supabase.co/functions/v1/ocade-app/'
  if ((await request.post(fn + 'chat', { data: {} })).status() !== 401) note('api', 'chat answers without sign-in')
  if ((await request.post(fn + 'chat', { data: {}, headers: { Authorization: 'Bearer forged.token.value' } })).status() !== 401) note('api', 'chat accepts a forged token')
  if ((await request.post(fn + 'ci-session', { data: { account: 1 } })).status() < 400) note('api', 'CI sign-in works outside CI')
  const cors = await request.fetch(fn + 'chat', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } })
  if ((cors.headers()['access-control-allow-origin'] || '').includes('evil')) note('api', 'CORS allows any site')

  // Release: the live site is this commit; the service worker never touches the offline model, so an update
  // or a merge cannot delete or re-download it; the offline engine is cached for good.
  const release = (await (await request.get('/investor-assets/release.txt')).text()).trim()
  if (process.env.GITHUB_SHA && !release.startsWith(process.env.GITHUB_SHA)) note('release', `live is ${release}, expected ${process.env.GITHUB_SHA}`)
  const sw = await (await request.get('/sw.js')).text()
  if (/ocade-models|getDirectory|removeEntry|offline\/model/.test(sw)) note('release', 'the service worker touches the offline model')
  if ((await request.get('/sw.js')).headers()['cache-control'] !== 'no-store') note('release', 'sw.js may be cached, updates would stall')
  if (!/immutable/.test((await request.get('/offline/engine/ocade.wasm')).headers()['cache-control'] || '')) note('release', 'offline engine is not cached for good')

  // Performance under a slow phone network: the sign-in screen still comes up.
  if (info.project.use.channel === 'chromium') {
    const slow = await context.newPage()
    const cdp = await context.newCDPSession(slow)
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 50000, uploadThroughput: 20000 })
    const start = Date.now()
    await slow.goto('/app', { timeout: 60000 }).catch(() => {})
    await expect(slow.locator('#login')).toBeVisible({ timeout: 60000 }).catch(() => note('slow network', 'sign-in screen did not appear within 60 s'))
    if (Date.now() - start > 30000) note('slow network', `sign-in screen took ${Math.round((Date.now() - start) / 1000)} s on a slow connection`)
    await slow.close()
  }

  // Accessibility: the keyboard reaches the email field and the sign-in buttons.
  await page.goto('/app')
  const reached = new Set()
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('Tab')
    reached.add(await page.evaluate(() => document.activeElement?.id || ''))
  }
  for (const id of ['email', 'google']) if (!reached.has(id)) note('keyboard', `#${id} cannot be reached with Tab`)
})

test.afterAll(async ({}, info) => {
  console.log(`\n=== ${findings.length} findings (${info.project.name}) ===\n` + [...new Set(findings)].join('\n'))
  expect([...new Set(findings)]).toEqual([])
})
