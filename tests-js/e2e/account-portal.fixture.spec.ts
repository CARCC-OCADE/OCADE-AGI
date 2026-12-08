import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { expect, type Page, type Route, test } from '@playwright/test'

const PORTAL = path.resolve(import.meta.dirname, '../../apps/account-portal')
const SUPABASE = 'https://sazhgaisyhkdbrooycdv.supabase.co'
const ENV = { SUPABASE_URL: SUPABASE, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' }
const CORS = { 'access-control-allow-origin': 'https://ocade.in', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

interface Account { id: string; email: string; computers: { id: string; name: string }[]; usedPercentage: number }
interface Backend { account: Account | null; usageStatus: number; rpcCalls: string[]; offline?: boolean }

const alice: Account = { id: 'u-alice', email: 'alice@example.test', usedPercentage: 12.5, computers: [{ id: 'c-1', name: 'Alice laptop' }, { id: 'c-3', name: 'Alice tablet' }] }
const bob: Account = { id: 'u-bob', email: 'bob@example.test', usedPercentage: 80, computers: [{ id: 'c-2', name: 'Bob desktop' }] }

let worker: { fetch(request: Request, env: typeof ENV): Promise<Response> }

test.beforeAll(async () => {
  execFileSync(process.execPath, ['build.mjs'], { cwd: PORTAL, stdio: 'ignore' })
  worker = (await import(`${pathToFileURL(path.join(PORTAL, 'dist/worker.mjs')).href}?t=${Date.now()}`)).default
})

function json(route: Route, status: number, body: unknown): Promise<void> {
  return route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

function session(account: Account): string {
  return JSON.stringify({ access_token: 'fixture-token', refresh_token: 'fixture-refresh', token_type: 'bearer', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: account.id, email: account.email } })
}

async function open(page: Page, backend: Backend, signedIn: boolean): Promise<void> {
  if (signedIn && backend.account) {
    const stored = session(backend.account)
    await page.addInitScript(value => { if (!localStorage.getItem('sb-sazhgaisyhkdbrooycdv-auth-token')) { localStorage.setItem('sb-sazhgaisyhkdbrooycdv-auth-token', value) } }, stored)
  }

  await page.route('https://ocade.in/**', async route => {
    const response = await worker.fetch(new Request(route.request().url(), { method: route.request().method() }), ENV)
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) })
  })

  await page.route(`${SUPABASE}/**`, async route => {
    const request = route.request()
    const url = new URL(request.url())

    // Playwright's offline switch does not stop fulfilled routes, so the fixture drops the connection itself.
    if (backend.offline) { return route.abort('internetdisconnected') }

    if (request.method() === 'OPTIONS') { return route.fulfill({ status: 204, headers: CORS }) }

    if (url.pathname === '/auth/v1/user') {
      return backend.account ? json(route, 200, { id: backend.account.id, email: backend.account.email, aud: 'authenticated' }) : json(route, 401, { msg: 'no session' })
    }

    const rpc = url.pathname.replace('/rest/v1/rpc/', '')
    backend.rpcCalls.push(`${request.method()} ${url.pathname}`)

    if (rpc === 'ocade_my_usage') {
      return backend.usageStatus === 200
        ? json(route, 200, { plan: 'pro', unlimited: false, windows: [{ kind: 'online_session', unlimited: false,
          usedPercentage: backend.account!.usedPercentage, remainingPercentage: 100 - backend.account!.usedPercentage, resetsAt: '2026-12-09T19:00:00Z' }] })
        : json(route, backend.usageStatus, { message: 'fixture failure' })
    }

    if (rpc === 'ocade_my_computers') {
      return json(route, 200, backend.account!.computers.map(c => ({ ...c, kind: 'agent', revoked_at: null, last_seen_at: new Date().toISOString(), created_at: new Date().toISOString() })))
    }

    if (rpc === 'ocade_revoke_my_computer') {
      const target = (request.postDataJSON() as { p_device: string }).p_device

      backend.account!.computers = backend.account!.computers.filter(c => c.id !== target)

      return json(route, 200, true)
    }

    if (url.pathname === '/functions/v1/ocade-provider-keys') { return json(route, 200, { configured: false }) }

    return json(route, 403, { message: 'not permitted' })
  })

  await page.goto('https://ocade.in/account/usage')
}

const fresh = (account: Account | null, usageStatus = 200): Backend => ({ account: account && structuredClone(account), usageStatus, rpcCalls: [] })

test('signed out: truthful sign-in prompt and no account data', async ({ page }) => {
  await open(page, fresh(null), false)
  await expect(page.locator('#notice')).toContainText('Sign in')
  await expect(page.getByRole('link', { name: /Sign in to OCADE/ })).toBeVisible()
  await expect(page.locator('#usage')).toBeHidden()
  await expect(page.locator('#computers')).toBeHidden()
})

test('signed in: usage as percentages with a reset time, computers listed', async ({ page }) => {
  await open(page, fresh(alice), true)
  await expect(page.locator('#account')).toHaveText('alice@example.test')
  await expect(page.locator('#windows')).toContainText('12.5% used')
  await expect(page.locator('#windows')).toContainText('87.5% left')
  await expect(page.locator('#windows')).toContainText('Resets')
  await expect(page.locator('#computer-rows')).toContainText('Alice laptop')
  await page.screenshot({ path: 'e2e/test-results/signed-in.png', fullPage: true })
})

test('an account switch never leaves the previous account on the page', async ({ page }) => {
  const backend = fresh(alice)
  await open(page, backend, true)
  await expect(page.locator('#computer-rows')).toContainText('Alice laptop')
  backend.account = structuredClone(bob)
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.locator('#account')).toHaveText('bob@example.test')
  await expect(page.locator('#computer-rows')).toContainText('Bob desktop')
  await expect(page.locator('body')).not.toContainText('Alice laptop')
  await expect(page.locator('body')).not.toContainText('alice@example.test')
})

test('a failed usage request says so and shows no invented numbers', async ({ page }) => {
  await open(page, fresh(alice, 500), true)
  await expect(page.locator('#notice')).toContainText('could not be loaded')
  await expect(page.locator('#windows')).toBeEmpty()
})

test('going offline is reported as offline, never as being signed out', async ({ page }) => {
  const backend = fresh(alice)
  await open(page, backend, true)
  await expect(page.locator('#windows')).toContainText('12.5% used')
  backend.offline = true
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.locator('#notice')).toContainText(/offline/i)
  await expect(page.getByRole('link', { name: /Sign in to OCADE/ })).toBeHidden()
})

test('revoking a computer asks first and calls the backend once', async ({ page }) => {
  const backend = fresh(alice)
  await open(page, backend, true)
  page.once('dialog', dialog => void dialog.accept())
  await page.getByRole('button', { name: /Revoke/ }).first().click()
  await expect(page.locator('#computer-message')).toContainText('was revoked')
  expect(backend.rpcCalls.filter(call => call.includes('ocade_revoke_my_computer'))).toHaveLength(1)
})

test('phone width: no horizontal scrolling, controls reachable by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await open(page, fresh(alice), true)
  await expect(page.locator('#windows')).toContainText('12.5% used')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await page.keyboard.press('Tab')
  const focused = await page.evaluate(() => document.activeElement?.tagName)
  expect(['A', 'BUTTON', 'INPUT']).toContain(focused)
  await page.screenshot({ path: 'e2e/test-results/phone.png', fullPage: true })
})
