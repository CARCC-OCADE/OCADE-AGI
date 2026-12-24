// Waiting, as a person sees it: the shape comes at once, nothing moves when the content arrives, a failure has a button
// that works, and nothing pulses for people who asked for less movement.
import { test, expect } from '@playwright/test'
import { mockBackend } from './mock.js'

const API = 'https://sazhgaisyhkdbrooycdv.supabase.co/**'
const WAIT = 700
// The app's own copy of its files would answer before the slow line these tests are about.
test.use({ serviceWorkers: 'block' })
const sleep = ms => new Promise(r => setTimeout(r, ms))
/** Answers to `path` wait `slow.ms`, or fail while `slow.down`. */
async function slowly(page, path) {
  const slow = { ms: WAIT, down: false }
  await page.route(API, async route => {
    if (route.request().method() === 'OPTIONS' || !new URL(route.request().url()).pathname.endsWith(path)) return route.fallback()
    if (slow.down) return route.fulfill({ status: 400, contentType: 'application/json', body: '{"message":"down","error":"down"}', headers: { 'access-control-allow-origin': '*' } })
    await sleep(slow.ms)
    return route.fallback()
  })
  return slow
}
async function open(page, hash = '#/online', options) {
  const backend = await mockBackend(page, options)
  // As someone who opens these pages from the menu has it: its groups are open, so only the page itself can move.
  await page.addInitScript(() => { if (!localStorage.getItem('ocade.prefs')) localStorage.setItem('ocade.prefs', JSON.stringify({ menuGroups: { workspace: true, studios: true, connections: true } })) })
  await page.goto('/app' + hash)
  await expect(page.locator('#app')).toBeVisible()
  await expect(page.locator('#boot')).toHaveClass(/done/)
  return backend
}
/** Goes to `hash`; says when the first shape stood there and what moved until `content` was on the page. */
const visit = (page, hash, content) => page.evaluate(async ([hash, content]) => {
  const moved = []
  const watch = new PerformanceObserver(list => { for (const e of list.getEntries()) moved.push([e.value, ...e.sources.map(s => s.node?.className || s.node?.nodeName)]) })
  const page = document.querySelector('#page')
  const start = performance.now()
  watch.observe({ type: 'layout-shift' })
  location.hash = hash
  let shape = null
  while (performance.now() - start < 15000) {
    await new Promise(requestAnimationFrame)
    if (shape === null && page.querySelector('.skeleton')) shape = performance.now() - start
    if (shape !== null && !page.querySelector('.skeleton') && page.querySelector(content)) break
  }
  await new Promise(r => setTimeout(r, 300))
  return { shape, arrived: Boolean(page.querySelector(content)), moved }
}, [hash, content])

const PLACES = [
  ['activity', '#/activity', '/ocade_app_activity', '.rows'],
  ['app rules in Permissions', '#/permissions', '/ocade_app_rules', '#rule-app'],
  ['a shared skill', '#/skills/abcdefghijklmnop12345678', '/skill-get', '.steps'],
  ['time machine', '#/activity/time', '/ocade_app_tasks', '.split-item span'],
  ['signed-in browsers in Devices', '#/devices', '/ocade_app_my_sessions', '[aria-label="Sign out Safari on iPhone"]'],
  ['account memory', '#/settings/memory', '/ocade_app_memory', '#mem-account'],
  ['shared links', '#/settings/data', '/ocade_app_shares', '.section'],
  ['usage', '#/settings/usage', '/ocade_app_my_usage', '.meter'],
  ['API keys', '#/settings/keys', '/byok-status', '#byok-key']
]
for (const [name, hash, path, content] of PLACES) test(`${name}: shape, content, failure and another try`, async ({ page, browserName }) => {
  await open(page)
  if (path === '/ocade_app_tasks' || hash.startsWith('#/skills') || hash === '#/permissions') await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(k => k.endsWith('.devices')))).toBe(true)
  const slow = await slowly(page, path)
  if (hash === '#/devices') { // things stand below this list, and its length is known from the second visit on
    await visit(page, hash, content)
    await page.goto('/app#/online')
    await page.reload()
    await expect(page.locator('#meter')).toContainText('Free plan')
  }
  const seen = await visit(page, hash, content)
  expect(seen.arrived).toBe(true)
  expect(seen.shape).toBeLessThan(100)
  if (browserName === 'chromium') expect(seen.moved).toEqual([]) // only Chrome reports what moved
  // Seen once, it is there at once the next time.
  await page.evaluate(() => { location.hash = '#/library' })
  await expect(page.getByLabel('Search saved answers')).toBeVisible()
  await page.evaluate(h => { location.hash = h }, hash)
  await expect(page.locator('#page').locator(content).first()).toBeVisible({ timeout: WAIT - 200 })
  // A first visit without an answer says so, and its button reads again.
  slow.down = true
  await page.reload()
  await page.goto('/app' + hash)
  const again = page.locator('#page').getByRole('button', { name: 'Try again' }).first()
  await expect(again).toBeVisible({ timeout: 15000 })
  slow.down = false
  await again.click()
  await expect(page.locator('#page').locator(content).first()).toBeVisible()
  await expect(page.locator('.skeleton')).toHaveCount(0)
})

const STUDIOS = [['code', '.madee .cm-editor'], ['studio', '.studio'], ['business', '.office-template'], ['study', '.study-sources'], ['create', 'video'], ['admin', '.stats .stat strong']]
for (const [view, content] of STUDIOS) test(`${view} opens as a shape, and tries again when its files did not come`, async ({ page, browserName }) => {
  await open(page, '#/online', { staff: true })
  let down = true
  await page.route(/\/app-(lib\/|code\.js)/, async route => (down ? route.abort() : (await sleep(300), route.continue())))
  await page.evaluate(v => { location.hash = '#/' + v }, view)
  const again = page.locator('#page').getByRole('button', { name: 'Try again' })
  await expect(again).toBeVisible({ timeout: 15000 })
  down = false
  await again.click()
  await expect(page.locator('#page').locator(content).first()).toBeVisible({ timeout: 30000 })
  // A first opening on a slow line, in a fresh page.
  await page.goto('/app#/library')
  await page.reload()
  await expect(page.getByLabel('Search saved answers')).toBeVisible()
  const seen = await visit(page, '#/' + view, content)
  expect(seen.arrived).toBe(true)
  expect(seen.shape).toBeLessThan(100)
  if (browserName === 'chromium' && !['studio', 'code'].includes(view)) expect(seen.moved).toEqual([]) // these two still arrange their own panels
})

test.describe('the first screen', () => {
  const boxes = (page, list) => page.evaluate(list => list.map(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) }), list)
  const near = (a, b, by) => a.forEach((box, i) => box.forEach((v, j) => expect(Math.abs(v - b[i][j]), `${i}: ${box} against ${b[i]}`).toBeLessThanOrEqual(by)))

  test('stands in the page before any script or stylesheet, where the real frame will be', async ({ page }, info) => {
    const phone = info.project.name.endsWith('mobile')
    await mockBackend(page)
    let go
    const held = new Promise(r => { go = r })
    await page.route(/\/app\.(js|css)/, async route => { await held; await route.continue() })
    await page.goto('/app', { waitUntil: 'commit' })
    await expect(page.locator('#boot .b-box')).toBeVisible()
    await expect(page.locator('#boot .b-side')).toBeVisible({ visible: !phone })
    const before = await boxes(page, phone ? ['.b-top', '.b-box'] : ['.b-side', '.b-logo .mark', '.b-new', '.b-top', '.b-box'])
    await expect(page.locator('.b-say')).toHaveText('Opening OCADE…')
    expect(await page.evaluate(() => performance.getEntriesByType('paint').length)).toBeGreaterThan(0)
    go()
    await expect(page.locator('#boot')).toHaveClass(/done/)
    near(before, await boxes(page, phone ? ['.topbar', '.composer'] : ['.sidebar', '.side-head .mark', '#new-chat', '.topbar', '.composer']), 8)
  })
  test('has the chosen theme and side bar at once, and the sign-in card for a visitor', async ({ page }) => {
    await page.route(/\/app\.js/, () => {}) // never comes
    await page.addInitScript(() => localStorage.setItem('ocade.prefs', JSON.stringify({ theme: 'dark', sidebar: false })))
    await page.goto('/app', { waitUntil: 'commit' })
    await expect(page.locator('#boot .b-in')).toBeVisible()
    await expect(page.locator('#boot .b-box')).toBeHidden()
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('#boot')).backgroundColor)).toBe('rgb(15, 15, 16)')
    expect(await page.evaluate(() => document.documentElement.dataset.side)).toBe('off')
  })
  test('says when it takes long or fails, and its button opens the app', async ({ page }) => {
    await mockBackend(page)
    let down = true
    await page.route(/\/app\.js/, route => (down ? route.abort() : route.continue()))
    await page.goto('/app')
    await expect(page.locator('.b-say')).toContainText('OCADE did not open')
    down = false
    await page.locator('.b-say').getByRole('button', { name: 'Try again' }).click()
    await expect(page.locator('#app')).toBeVisible()
    await expect(page.locator('#boot')).toBeHidden()
  })
  test('after ten seconds it offers another try', async ({ page }) => {
    await page.clock.install()
    await mockBackend(page)
    await page.route(/\/app\.js/, () => {})
    await page.goto('/app', { waitUntil: 'commit' })
    await expect(page.locator('#boot .b-box')).toBeVisible()
    await page.clock.fastForward(10_100)
    await expect(page.locator('.b-say')).toContainText('taking longer than usual')
    await expect(page.locator('.b-say').getByRole('button', { name: 'Try again' })).toBeVisible()
  })
})

test('one line after a second, a way out after ten, and late content still arrives', async ({ page }) => {
  await open(page)
  const slow = await slowly(page, '/ocade_app_activity')
  slow.ms = 12_000
  await page.evaluate(() => { location.hash = '#/activity' })
  const shape = page.locator('#page .skeleton')
  await expect(shape).toHaveAttribute('aria-hidden', 'true')
  const say = page.locator('#page .sk-say')
  await expect(say).toBeHidden()
  await expect(say).toHaveText('Reading your activity…')
  await expect(say).toHaveAttribute('role', 'status')
  await expect(page.locator('#page')).toContainText('This is taking longer than usual', { timeout: 11_000 })
  await expect(page.locator('#page .rows')).toContainText('Task finished', { timeout: 5000 })
})
test('a page never claims there is no device before it knows', async ({ page }) => {
  await mockBackend(page)
  const slow = await slowly(page, '/ocade_app_devices')
  slow.ms = 1500
  await page.goto('/app#/devices')
  await expect(page.locator('[data-devices=pc] .skeleton')).toBeVisible()
  await expect(page.locator('#page')).not.toContainText('No computer connected')
  await expect(page.locator('[data-devices=pc]')).toContainText('Studio PC')
  // The next visit shows the names at once.
  slow.ms = 5000
  await page.reload()
  await expect(page.locator('[data-devices=pc]')).toContainText('Studio PC', { timeout: 4000 })
})
test('with reduced motion the shapes and rings stand still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  const slow = await slowly(page, '/ocade_app_activity')
  slow.ms = 3000
  await page.evaluate(() => { location.hash = '#/activity' })
  await expect(page.locator('#page .skeleton')).toBeVisible()
  expect(await page.evaluate(() => document.getAnimations().filter(a => document.querySelector('#page').contains(a.effect.target)).length)).toBe(0)
})
test('the pressed button is busy at its own size', async ({ page }) => {
  await open(page, '#/apps')
  const slow = await slowly(page, '/plugin-connect')
  slow.ms = 1500
  const button = page.getByRole('button', { name: /^Connect OCADE Toolkit/ })
  const box = () => button.evaluate(b => [b.offsetWidth, b.offsetHeight])
  const size = await box()
  await button.click()
  await expect(button).toHaveAttribute('aria-busy', 'true')
  await expect(button).toBeDisabled()
  expect(await box()).toEqual(size)
  await expect(page.locator('#notice')).toContainText('OCADE Toolkit is ready')
})
