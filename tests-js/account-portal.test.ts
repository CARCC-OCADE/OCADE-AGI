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
