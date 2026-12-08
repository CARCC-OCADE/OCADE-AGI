import { expect, test } from 'vitest'

import { percentage, resetTime, windowName } from '../apps/account-portal/view'
import { createAccountWorker } from '../apps/account-portal/worker'

const worker = createAccountWorker({ script: 'export{}', style: 'body{}', scriptPath: '/account/client-test.js', stylePath: '/account/styles-test.css' })
const origin = 'https://ocade.in'
const env = { SUPABASE_URL: 'https://sazhgaisyhkdbrooycdv.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' }

test('usage values display percentages and local reset times, including exhausted and shared allowances', () => {
  expect(percentage(0)).toBe('0%')
  expect(percentage(12.25)).toBe('12.25%')
  expect(percentage(100)).toBe('100%')
  expect(() => percentage(101)).toThrow()
  expect(() => percentage(Number.NaN)).toThrow()
  expect(windowName('online_session')).toBe('Chat + OCADE WORK')
  expect(resetTime('2026-12-07T19:00:00Z').length).toBeGreaterThan(0)
})

test('account configuration cannot expose a service key or connect the customer to staging', async () => {
  const request = new Request(origin + '/account/config')
  const publicConfig = await worker.fetch(request, env)
  expect(await publicConfig.json()).toEqual({ url: env.SUPABASE_URL, publishableKey: env.SUPABASE_PUBLISHABLE_KEY })

  for (const invalid of [
    { ...env, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_fixture' },
    { ...env, SUPABASE_URL: 'https://auyapercxxptziyngycx.supabase.co' }
  ]) {
    const response = await worker.fetch(request, invalid)
    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain(invalid.SUPABASE_PUBLISHABLE_KEY)
  }
})

test('the portal uses same-origin static scripts, private configuration caching and strict request boundaries', async () => {
  const response = await worker.fetch(new Request(origin + '/account/usage'), env)
  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'")
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.text()).toContain('src="/account/client-test.js"')
  expect((await worker.fetch(new Request('https://elsewhere.invalid/account/usage'), env)).status).toBe(404)
  expect((await worker.fetch(new Request(origin + '/account/usage', { method: 'POST' }), env)).status).toBe(405)
  expect((await worker.fetch(new Request(origin + '/account/private'), env)).status).toBe(404)
  expect(await (await worker.fetch(new Request(origin + '/account/usage', { method: 'HEAD' }), env)).text()).toBe('')
})

test('staff limit fields accept whole numbers, allow plan defaults only where the database does, and reject the rest', async () => {
  const { parseLimit } = await import('../apps/account-portal/view')
  expect(parseLimit('28', true)).toBe(28)
  expect(parseLimit('0', true)).toBe(0)
  expect(parseLimit('1000000', false)).toBe(1_000_000)
  expect(parseLimit(' ', false)).toBeNull()

  for (const bad of ['', '-1', '1.5', '1e3', '1000001', 'abc']) {
    expect(() => parseLimit(bad, true), bad).toThrow()
  }
})

test('the owner staff section ships hidden and is populated only after the owner-only RPC answers', async () => {
  const html = await (await worker.fetch(new Request(origin + '/account/usage'), env)).text()
  expect(html).toMatch(/<section id="staff" hidden>/)
})

test('computer status reflects revocation, first connection and recent contact only', async () => {
  const { computerStatus } = await import('../apps/account-portal/view')
  const now = Date.parse('2026-12-07T12:00:00Z')
  const base = { id: 'x', name: 'Laptop', platform: 'win32', kind: 'agent', softwareVersion: '1', createdAt: '2026-12-01T00:00:00Z' }
  expect(computerStatus({ ...base, lastSeenAt: null, revokedAt: null }, now)).toBe('never-connected')
  expect(computerStatus({ ...base, lastSeenAt: '2026-12-07T11:59:30Z', revokedAt: null }, now)).toBe('online')
  expect(computerStatus({ ...base, lastSeenAt: '2026-12-07T11:50:00Z', revokedAt: null }, now)).toBe('offline')
  expect(computerStatus({ ...base, lastSeenAt: 'garbage', revokedAt: null }, now)).toBe('offline')
  expect(computerStatus({ ...base, lastSeenAt: '2026-12-07T11:59:59Z', revokedAt: '2026-12-07T11:00:00Z' }, now)).toBe('revoked')
  expect(computerStatus({ ...base, lastSeenAt: '2026-12-08T12:00:00Z', revokedAt: null }, now)).toBe('offline')
})

test('the computers section ships hidden until the account RPC answers', async () => {
  const html = await (await worker.fetch(new Request(origin + '/account/usage'), env)).text()
  expect(html).toMatch(/<section id="computers" hidden>/)
})

test('the help section is static, makes no download claims, and keeps legal links', async () => {
  const html = await (await worker.fetch(new Request(origin + '/account/usage'), env)).text()
  expect(html).toContain('<section id="help">')
  expect(html).toContain('href="/terms"')
  expect(html).toContain('href="/privacy"')
  expect(html).not.toMatch(/\.(exe|msi|dmg|pkg|appimage|deb)\b/i)
  expect(html).toContain('does not run actions on your computer yet')
})

test('the Connect button is only the pairing link and offers no download', async () => {
  const html = await (await worker.fetch(new Request(origin + '/account/usage'), env)).text()
  expect(html).toContain('href="ocade-companion://connect"')
  expect(html).toContain('nothing to download here')
})
