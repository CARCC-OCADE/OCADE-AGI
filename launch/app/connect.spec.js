// Connecting for real: the web app in a browser, the real server on a real Postgres (supabase/tests/stack.mjs) and the
// real Companion program. Nobody sees or types a device code. Needs Postgres, Docker, Deno (DENO) and the Companion's
// Python (COMPANION_PYTHON); skipped where they are missing.
import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const LIVE = 'https://sazhgaisyhkdbrooycdv.supabase.co'
const SESSION_KEY = 'sb-sazhgaisyhkdbrooycdv-auth-token'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'
const PYTHON = process.env.COMPANION_PYTHON
let s, folder
const running = []

test.describe.configure({ mode: 'serial' })
test.beforeAll(async ({}, info) => {
  test.skip(info.project.name !== 'chromium-desktop' || !PYTHON || !process.env.DENO, 'needs the local server and the Companion')
  const { start } = await import('../../supabase/tests/stack.mjs')
  s = await start({ port: 54521 })
  folder = mkdtempSync(join(tmpdir(), 'ocade-e2e-'))
  s.psql("insert into public.ocade_app_accounts (user_id, terms_version, tour_done) select gen_random_uuid(), 'x', true where false")
})
test.afterAll(async () => {
  for (const p of running) p.kill()
  await s?.stop()
  if (folder) rmSync(folder, { recursive: true, force: true })
})

function companion(name, ...args) {
  const p = spawn(PYTHON, [join('..', 'apps', 'companion', 'tests', 'against.py'), s.base + '/functions/v1/ocade-app', join(folder, name), ...args], { env: { ...process.env, NO_PROXY: '127.0.0.1' } })
  running.push(p)
  let out = ''
  for (const stream of [p.stdout, p.stderr]) stream.on('data', d => { out += d })
  const ended = new Promise(r => p.on('exit', r))
  return { p, ended, out: () => out, says: async text => { await expect.poll(() => out, { timeout: 20000 }).toContain(text); return out } }
}
/** A person's browser on ocade.in, with this machine's server behind it. */
async function browserOf(browser, person, options = {}) {
  const context = await browser.newContext({ baseURL: `http://127.0.0.1:${process.env.PORT || 4173}`, ...options })
  const page = await context.newPage()
  s.psql(`insert into public.ocade_app_accounts (user_id, terms_version, terms_at, tour_done) values ('${person.id}', '2026-12-17', now(), true) on conflict do nothing`)
  await page.route(LIVE + '/**', async route => {
    const r = route.request()
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
    const headers = { ...r.headers() }
    delete headers.host
    const answer = await fetch(r.url().replace(LIVE, s.base), { method: r.method(), headers, body: r.postDataBuffer() || undefined })
    route.fulfill({ status: answer.status, headers: { 'content-type': answer.headers.get('content-type') || 'application/json', 'access-control-allow-origin': '*' }, body: Buffer.from(await answer.arrayBuffer()) }).catch(() => {})
  })
  await page.routeWebSocket(LIVE.replace('https', 'wss') + '/**', () => {})
  await page.addInitScript(([key, p]) => {
    if (localStorage.getItem(key) || sessionStorage.getItem('ocade.ended')) return
    localStorage.setItem(key, JSON.stringify({ access_token: p.token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3500, user: { id: p.id, email: p.email, aud: 'authenticated', role: 'authenticated' } }))
    sessionStorage.setItem('ocade.setupAsked', '1')
  }, [SESSION_KEY, person])
  return { page, context }
}
const fc = (name, args = {}) => ({ functionCall: { name, args } })
const send = async (page, text) => {
  await page.goto('/app#/control')
  await expect(page.locator('#device option').first()).toContainText('connected', { timeout: 15000 })
  await page.fill('#prompt', text)
  await page.locator('#send').click()
}
/** The one press that connects a device. */
const yes = page => page.locator('#ask-dialog').getByRole('button', { name: 'Add my device' }).click()
const noCode = async page => expect(await page.locator('body').innerText()).not.toMatch(/pairing code|enter the code|6-digit code|device code:/i)

test('a new person goes from Connect to a finished task in under two minutes, with no code', async ({ browser }) => {
  const began = Date.now()
  const me = s.person('new@example.com')
  const { page, context } = await browserOf(browser, me)
  await page.goto('/app#/devices')
  await expect(page.locator('#page')).toContainText('No computer connected')
  // They downloaded the Companion and opened it: it opens ocade.in, where they are signed in.
  const start = companion('pc', 'connect')
  const url = /OPEN https:\/\/ocade\.in(\S+)/.exec(await start.says('OPEN'))[1]
  await noCode(page)
  await page.goto(url)
  await yes(page)
  await expect(page.locator('#notice')).toContainText('is connected', { timeout: 15000 })
  expect(await start.ended).toBe(0)
  const serve = companion('pc', 'serve')
  s.state.model = [[fc('plan', { steps: ['write the list'] }), fc('write_file', { path: 'list.txt', content: 'milk' })], [fc('read_file', { path: 'list.txt' }), fc('finish', { summary: 'Your list is ready.' })]]
  await send(page, 'Write my shopping list')
  await expect(page.locator('.task .body')).toContainText('Your list is ready', { timeout: 30000 })
  await expect(page.locator('.speed')).toContainText('Steps2')
  expect(readFileSync(join(folder, 'pc', 'work', 'list.txt'), 'utf8')).toBe('milk')
  const took = (Date.now() - began) / 1000
  console.log(`from Connect to the first finished task: ${took.toFixed(1)} s without download and model time`)
  expect(took).toBeLessThan(120)

  // Undo from the browser puts the file back on the computer.
  await page.getByRole('button', { name: 'Undo this task' }).click()
  await page.getByRole('button', { name: 'Undo task' }).click()
  await expect(page.locator('#notice')).toContainText('Put back 1 file', { timeout: 15000 })
  expect(existsSync(join(folder, 'pc', 'work', 'list.txt'))).toBe(false)
  // The same job again needs no model.
  const calls = s.state.modelCalls.length
  await send(page, 'Write my shopping list')
  await expect(page.locator('.task .body')).toContainText('no model', { timeout: 20000 })
  expect(s.state.modelCalls.length).toBe(calls)
  serve.p.kill()
  await context.close()
})

test('the phone is a remote: an iPhone signs in, sends a task, allows a step, and gets the result', async ({ browser }) => {
  const me = s.person('new@example.com', IPHONE)
  const serve = companion('pc', 'serve')
  const { page, context } = await browserOf(browser, me, { userAgent: IPHONE, viewport: { width: 390, height: 844 }, hasTouch: true })
  await noCode(page)
  s.state.model = [[fc('run_command', { command: 'echo done > made.txt && rm -f nothing.txt' })], [fc('list_files'), fc('finish', { summary: 'Cleaned up.' })]]
  await send(page, 'Clean up my folder')
  const panel = page.locator('#form-panel')
  await expect(panel).toContainText('Allow OCADE to use command line?', { timeout: 20000 })
  await panel.getByRole('button', { name: 'Allow once' }).click()
  await expect(panel).toContainText('OCADE wants to delete or discard something', { timeout: 20000 })
  expect(existsSync(join(folder, 'pc', 'work', 'made.txt'))).toBe(false) // nothing ran before the answer
  await panel.getByRole('button', { name: 'Allow once' }).click()
  await expect(page.locator('.task .body')).toContainText('Cleaned up', { timeout: 20000 })
  expect(existsSync(join(folder, 'pc', 'work', 'made.txt'))).toBe(true)

  // Stop on the phone ends the work on the computer in under a second.
  s.state.model = [[fc('run_command', { command: 'sleep 60' })]]
  await send(page, 'Wait for a long time')
  await panel.getByRole('button', { name: 'Allow once' }).click({ timeout: 20000 })
  await expect.poll(() => s.psql("select log::text from public.ocade_app_tasks order by created_at desc limit 1"), { timeout: 10000 }).toContain('approve')
  await page.waitForTimeout(1500)
  const before = serve.out().split('"status": "cancelled"').length
  const pressed = Date.now()
  await page.evaluate(() => { location.hash = '#/stop' })
  await expect.poll(() => serve.out().split('"status": "cancelled"').length, { timeout: 5000, intervals: [20] }).toBeGreaterThan(before)
  console.log(`stop pressed on the phone to stopped on the computer: ${Date.now() - pressed} ms`)
  expect(Date.now() - pressed).toBeLessThan(1000)
  serve.p.kill()
  await context.close()
})

test("a stranger's link names the account and the device, and Cancel adds nothing", async ({ browser }) => {
  const victim = s.person('victim@example.com')
  const { page, context } = await browserOf(browser, victim)
  const { body } = await s.device('link-start', { name: "Mallory's PC", platform: 'Windows' })
  await page.goto('/app#/connect/' + body.claim)
  const ask = page.locator('#ask-dialog')
  await expect(ask).toContainText("Mallory's PC asked to join your account victim@example.com")
  await ask.getByRole('button', { name: 'Cancel' }).click()
  expect((await s.device('link-status', {}, body.token)).body.paired).toBe(false)
  await context.close()
})

test('an expired link says what to do next', async ({ browser }) => {
  const { page, context } = await browserOf(browser, s.person('late@example.com'))
  const { body } = await s.device('link-start', { name: 'PC', platform: 'Windows' })
  s.psql("update public.ocade_app_links set expires_at = now() - interval '1 minute'")
  await page.goto('/app#/connect/' + body.claim)
  await expect(page.locator('#notice')).toContainText('Open OCADE on the device again to get a new one')
  await context.close()
})

test('signed in to the wrong account: the device joins that account only, and can be moved', async ({ browser }) => {
  const [wrong, right] = [s.person('wrong@example.com'), s.person('right@example.com')]
  const first = companion('laptop', 'connect')
  const url = /OPEN https:\/\/ocade\.in(\S+)/.exec(await first.says('OPEN'))[1]
  const a = await browserOf(browser, wrong)
  await a.page.goto(url)
  await yes(a.page)
  await expect(a.page.locator('#notice')).toContainText('is connected', { timeout: 15000 })
  await first.ended
  const serve = companion('laptop', 'serve')
  const b = await browserOf(browser, right)
  await b.page.goto('/app#/devices')
  await expect(b.page.locator('#page')).toContainText('No computer connected')
  // Removed on the website: the program on the computer notices and ends.
  await a.page.goto('/app#/devices')
  await a.page.locator('[data-devices=pc]').getByRole('button', { name: 'Remove' }).click()
  await a.page.locator('#ask-dialog').getByRole('button', { name: 'Remove' }).click()
  await serve.says('this device was removed on ocade.in')
  expect(await serve.ended).toBe(1)
  const again = companion('laptop', 'connect')
  await b.page.goto(/OPEN https:\/\/ocade\.in(\S+)/.exec(await again.says('OPEN'))[1])
  await yes(b.page)
  await expect(b.page.locator('#notice')).toContainText('is connected', { timeout: 15000 })
  await a.context.close(); await b.context.close()
})

test('a lost phone is signed out from the computer and leaves by itself', async ({ browser }) => {
  const me = s.person('owner@example.com', 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140')
  const lost = s.person('owner@example.com', IPHONE)
  const phone = await browserOf(browser, lost, { userAgent: IPHONE, viewport: { width: 390, height: 844 } })
  await phone.page.goto('/app#/online')
  await expect(phone.page.locator('#app')).toBeVisible()
  const pc = await browserOf(browser, me)
  await pc.page.goto('/app#/devices')
  await pc.page.getByRole('button', { name: 'Sign out Safari on iPhone' }).click()
  await expect(pc.page.locator('#notice')).toContainText('Signed out on that device')
  await expect(phone.page.locator('#notice')).toContainText('signed out from another device', { timeout: 30000 })
  await expect(phone.page.locator('#login')).toBeVisible()
  await phone.context.close(); await pc.context.close()
})
