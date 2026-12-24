// The installed app for real: Chrome installs it, it opens in its own window, a new release reaches it by itself, a share
// from another app lands in the message box, and it opens without internet. Two real builds are served one after the
// other from the same address, as a deployment does.
import { test, expect, chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mockBackend } from './mock.js'

const PORT = 4178
const ORIGIN = `http://127.0.0.1:${PORT}`
let folder, server, live, releases

test.describe.configure({ mode: 'serial' })
test.beforeAll(async ({}, info) => {
  test.skip(info.project.name !== 'chromium-desktop', 'installing is driven through Chrome')
  test.setTimeout(240000)
  folder = mkdtempSync(join(tmpdir(), 'ocade-release-'))
  const next = join(folder, 'next')
  cpSync('.', next, { recursive: true, filter: f => !/node_modules|dist|test-results/.test(f) })
  symlinkSync(join(process.cwd(), 'node_modules'), join(next, 'node_modules'), 'junction') // a plain link needs an administrator on Windows
  const page = join(next, 'app', 'page.mjs')
  writeFileSync(page, readFileSync(page, 'utf8').replace('<span>New chat</span>', '<span>New chat in B</span>'))
  const app = join(next, 'app', 'app.js')
  writeFileSync(app, readFileSync(app, 'utf8') + "\ndocument.body.dataset.release = 'B'\n")
  execFileSync('node', ['build.mjs'], { cwd: next, env: { ...process.env, RELEASE_SHA: 'release-b' } })
  releases = { A: (await import(pathToFileURL('dist/worker.mjs').href)).default, B: (await import(pathToFileURL(join(next, 'dist/worker.mjs')).href)).default }
  live = 'A'
  server = createServer(async (req, res) => {
    const r = await releases[live].fetch(new Request(ORIGIN + req.url, { method: req.method }), { SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local-test' })
    res.writeHead(r.status, Object.fromEntries(r.headers))
    res.end(Buffer.from(await r.arrayBuffer()))
  })
  await new Promise(r => server.listen(PORT, '127.0.0.1', r))
})
test.afterAll(() => { server?.close(); if (folder) rmSync(folder, { recursive: true, force: true }) })

/** Chrome with its own profile; installs the app through the browser and opens the app's window. */
async function installed(use = {}, from = '/app') {
  live = 'A'
  const profile = mkdtempSync(join(folder, 'profile-'))
  const context = await chromium.launchPersistentContext(profile, { ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chromium' }), headless: true, args: ['--headless=new'], permissions: ['notifications'], ...use })
  const tab = context.pages()[0]
  const backend = await mockBackend(context)
  await tab.goto(ORIGIN + '/app')
  await expect(tab.locator('#app')).toBeVisible()
  await tab.evaluate(() => navigator.serviceWorker.ready)
  const cdp = await context.browser().newBrowserCDPSession()
  await cdp.send('PWA.install', { manifestId: ORIGIN + '/app', installUrlOrBundleUrl: ORIGIN + from })
  // DevTools installs open in a tab by default; people's installs open in the app's own window.
  await cdp.send('PWA.changeAppUserSettings', { manifestId: ORIGIN + '/app', displayMode: 'standalone' })
  const opened = context.waitForEvent('page')
  await cdp.send('PWA.launch', { manifestId: ORIGIN + '/app' })
  const app = await opened
  await app.waitForLoadState()
  await tab.goto('about:blank') // only the app's window is left on the site
  await app.bringToFront()
  await expect(app.locator('#app')).toBeVisible()
  return { context, tab, app, backend, cdp }
}

test('Chrome accepts the app as installable, with the OCADE icon and full-screen window', async () => {
  const { context, tab, app, cdp } = await installed()
  const page = await context.newCDPSession(app)
  expect((await page.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([])
  const manifest = JSON.parse((await page.send('Page.getAppManifest')).data)
  expect(manifest.icons.some(i => i.sizes === '512x512' && i.purpose.includes('maskable'))).toBe(true)
  expect(manifest.shortcuts.map(s => s.name)).toEqual(['New chat', 'New task', 'Did I?', 'Stop'])
  expect(manifest.protocol_handlers.every(p => p.protocol.startsWith('web+'))).toBe(true)
  expect(await app.evaluate(() => matchMedia('(display-mode: standalone)').matches)).toBe(true)
  await expect(app.locator('#install-app')).toBeHidden() // nothing left to install
  expect((await cdp.send('PWA.getOsAppState', { manifestId: ORIGIN + '/app' })).fileHandlers).toBeDefined()
  await context.close()
})
test('installed from the landing page, it is the same app and opens on the chat', async () => {
  const { context, app } = await installed({}, '/')
  await expect(app).toHaveURL(/\/app/)
  expect(JSON.parse((await (await context.newCDPSession(app)).send('Page.getAppManifest')).data).shortcuts).toHaveLength(3)
  await context.close()
})
test('the opening animation plays once, and never with reduced motion', async () => {
  const { context, app } = await installed()
  expect(await app.evaluate(() => localStorage.getItem('ocade.intro'))).toBe('1')
  await app.reload()
  await expect(app.locator('#app')).toBeVisible()
  expect(await app.locator('#boot').evaluate(n => n.classList.contains('intro'))).toBe(false)
  await context.close()
  const calm = await installed({ reducedMotion: 'reduce' })
  expect(await calm.app.evaluate(() => localStorage.getItem('ocade.intro'))).toBeNull()
  await calm.context.close()
})
test('installed at version A, it gets version B by itself and keeps the draft', async () => {
  const { context, app } = await installed()
  await expect(app.locator('#new-chat')).toHaveText(/^New chat/)
  expect(await app.evaluate(() => document.body.dataset.release)).toBeUndefined()
  // Headless Chrome sends no real input to an app window, so the text arrives the way an input method enters it.
  await app.locator('#prompt').evaluate(n => { n.value = 'half a sentence'; n.dispatchEvent(new InputEvent('input', { bubbles: true })) })
  live = 'B'
  await app.evaluate(() => dispatchEvent(new Event('focus'))) // the person returns to the app
  const strip = app.locator('#update-strip')
  await expect(strip).toContainText('OCADE was updated')
  await expect(app.locator('#prompt')).toHaveValue('half a sentence') // nothing reloads while something is typed
  await strip.getByRole('button', { name: 'Updated, reload' }).evaluate(b => b.click())
  await expect(app.locator('#new-chat')).toContainText('New chat in B')
  await expect(app.locator('body')).toHaveAttribute('data-release', 'B') // the script is the new one too, not only the page
  await expect(app.locator('#prompt')).toHaveValue('half a sentence')
  expect(await app.evaluate(() => matchMedia('(display-mode: standalone)').matches)).toBe(true)
  // The new release is also what opens without internet.
  await expect.poll(() => app.evaluate(() => caches.keys().then(k => k.filter(x => x.startsWith('ocade-shell-'))))).toEqual(['ocade-shell-release-b'])
  await context.setOffline(true)
  await app.reload()
  await expect(app.locator('#new-chat')).toContainText('New chat in B')
  await context.close()
})
test('an app opened after a release starts with the new version at once', async () => {
  const { context, app, cdp } = await installed()
  await app.close()
  live = 'B'
  const opened = context.waitForEvent('page')
  await cdp.send('PWA.launch', { manifestId: ORIGIN + '/app' })
  await expect((await opened).locator('#new-chat')).toContainText('New chat in B')
  await context.close()
})
test('Share to OCADE puts the text and file in the message box', async () => {
  const { context, app } = await installed()
  // What Android sends when OCADE is picked in another app's share sheet.
  await app.evaluate(() => {
    const f = document.createElement('form')
    Object.assign(f, { method: 'post', action: '/share-target', enctype: 'multipart/form-data' })
    const field = (name, value) => f.append(Object.assign(document.createElement('textarea'), { name, value }))
    field('title', 'Recipe'); field('text', 'Add onions'); field('url', 'https://food.example/1')
    const files = Object.assign(document.createElement('input'), { type: 'file', name: 'files' })
    const list = new DataTransfer()
    list.items.add(new File(['salt'], 'list.txt', { type: 'text/plain' }))
    files.files = list.files
    f.append(files)
    document.body.append(f)
    f.submit()
  })
  await expect(app.locator('#prompt')).toHaveValue('Recipe\nAdd onions\nhttps://food.example/1')
  await expect(app.locator('#attachments')).toContainText('list.txt')
  await context.close()
})
test('a notification with Allow and Deny answers from the notification', async () => {
  const { context, app } = await installed()
  const worker = context.serviceWorkers()[0]
  const shown = await worker.evaluate(async () => {
    const answers = []
    globalThis.fetch = async (url, init) => { answers.push([url, JSON.parse(init.body)]); return new Response('{}') }
    const wait = []
    const push = Object.assign(new Event('push'), { data: { json: () => ({ kind: 'needs_you', task: 't1', title: 'OCADE needs you', body: 'Make a payment', decide: 'https://x.example/decide', ticket: 'sealed' }) }, waitUntil: p => wait.push(p) })
    dispatchEvent(push)
    await Promise.all(wait)
    const [note] = await registration.getNotifications()
    const click = Object.assign(new Event('notificationclick'), { notification: note, action: 'deny', waitUntil: p => wait.push(p) })
    const seen = { title: note.title, actions: note.actions.map(a => a.title), stays: note.requireInteraction }
    dispatchEvent(click)
    await Promise.all(wait)
    return { seen, answers, left: (await registration.getNotifications()).length }
  })
  expect(shown).toEqual({ seen: { title: 'OCADE needs you', actions: ['Allow', 'Deny'], stays: true }, answers: [['https://x.example/decide', { ticket: 'sealed', allow: false }]], left: 0 })
  expect(app.isClosed()).toBe(false)
  await context.close()
})
