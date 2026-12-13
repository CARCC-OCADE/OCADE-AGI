import { expect, test, vi } from 'vitest'

import { ProviderCredentials } from '../supabase/functions/ocade-intelligence/provider-credentials'
import { handleProviderKeys, type KeyDependencies } from '../supabase/functions/ocade-provider-keys/handler'
import { credentialRpc } from '../supabase/functions/ocade-provider-keys/transport'

const key = 'fixture_customer_key_1234567890'

function request(method: string, body?: unknown, token = 'fixture-token') {
  return new Request('https://sazhgaisyhkdbrooycdv.supabase.co/functions/v1/ocade-provider-keys', {
    method, headers: { Origin: 'https://ocade.in', Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
}

function dependencies(overrides: Partial<KeyDependencies> = {}): KeyDependencies {
  return { verifyJwt: vi.fn(async () => ({ userId: 'account-a' })), metadata: vi.fn(async () => ({ configured: true, lastFour: '7890' })),
    save: vi.fn(async () => undefined), remove: vi.fn(async () => undefined), validate: vi.fn(async () => 'valid' as const), ...overrides }
}

test('validated BYOK is bound to JWT identity and only masked metadata leaves the boundary', async () => {
  const deps = dependencies()
  const response = await handleProviderKeys(request('POST', { key, userId: 'account-b' }), deps)
  const body = await response.text()

  expect(response.status).toBe(200)
  expect(deps.save).toHaveBeenCalledWith('account-a', key)
  expect(JSON.parse(body)).toEqual({ configured: true, lastFour: '7890' })
  expect(body).not.toContain(key)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
})

test.each(['invalid', 'quota', 'unavailable'] as const)('a %s provider result never replaces a stored key', async result => {
  const deps = dependencies({ validate: vi.fn(async () => result) })
  const response = await handleProviderKeys(request('POST', { key }), deps)

  expect(response.status).toBe({ invalid: 400, quota: 429, unavailable: 503 }[result])
  expect(deps.save).not.toHaveBeenCalled()
})

test('anonymous, foreign-origin and oversized requests never validate or store a key', async () => {
  const deps = dependencies({ verifyJwt: vi.fn(async () => null) })
  expect((await handleProviderKeys(request('POST', { key }), deps)).status).toBe(401)
  const foreign = request('POST', { key })
  foreign.headers.set('Origin', 'https://attacker.invalid')
  expect((await handleProviderKeys(foreign, deps)).status).toBe(403)
  const huge = request('POST', { key: 'a'.repeat(3000) })
  huge.headers.set('Content-Length', '3000')
  expect((await handleProviderKeys(huge, deps)).status).toBe(413)
  expect(deps.validate).not.toHaveBeenCalled()
  expect(deps.save).not.toHaveBeenCalled()
})

test('revocation uses the verified owner and does not expose internal storage errors', async () => {
  const deps = dependencies()
  expect(await (await handleProviderKeys(request('DELETE'), deps)).json()).toEqual({ configured: false })
  expect(deps.remove).toHaveBeenCalledWith('account-a')
  const failed = await handleProviderKeys(request('GET'), dependencies({ metadata: vi.fn(async () => { throw new Error(key) }) }))
  expect(failed.status).toBe(503)
  expect(await failed.text()).not.toContain(key)
})

test('customer key selection and lookup failure cannot fall back to company credentials', () => {
  const company = { primary: 'company-a', secondary: 'company-b', tertiary: 'company-c' }
  const own = new ProviderCredentials(company)
  own.selectCustomer(key)
  expect(own.slots).toEqual(['primary'])
  expect(own.forSlot('primary')).toBe(key)
  expect(own.forSlot('secondary')).toBe('')
  expect(company.primary).toBe('company-a')
  own.unavailable()
  expect(own.ready).toBe(false)
  expect(own.forSlot('primary')).toBe('')
  const defaultRequest = new ProviderCredentials(company)
  defaultRequest.selectCustomer(null)
  expect(defaultRequest.slots).toEqual(['primary', 'secondary', 'tertiary'])
})


test('PostgREST void operations succeed without parsing a nonexistent JSON body', async () => {
  const transport = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }))
  await expect(credentialRpc('https://sazhgaisyhkdbrooycdv.supabase.co', 'sb_secret_fixture', 'ocade_delete_provider_key', { p_user_id: 'account-a' }, transport)).resolves.toBeNull()
  const request = transport.mock.calls[0][1]!
  expect(new Headers(request.headers).has('Authorization')).toBe(false)
  expect(new Headers(request.headers).get('apikey')).toBe('sb_secret_fixture')
})

test('the official Supabase browser SDK can preflight its client-info header', async () => {
  const preflight = new Request('https://sazhgaisyhkdbrooycdv.supabase.co/functions/v1/ocade-provider-keys', {
    method: 'OPTIONS', headers: { Origin: 'https://ocade.in', 'Access-Control-Request-Headers': 'authorization,apikey,content-type,x-client-info' }
  })

  const response = await handleProviderKeys(preflight, dependencies())

  expect(response.status).toBe(204)
  expect(response.headers.get('Access-Control-Allow-Headers')).toContain('x-client-info')
})

test('a chunked body past the cap is refused without being buffered or validated', async () => {
  const deps = dependencies()
  let pulled = 0

  const stream = new ReadableStream<Uint8Array>({ pull(controller) {
    pulled += 1
    controller.enqueue(new Uint8Array(1024).fill(97))

    if (pulled > 50) {controller.close()}
  } })

  const chunked = new Request('https://sazhgaisyhkdbrooycdv.supabase.co/functions/v1/ocade-provider-keys', {
    method: 'POST', headers: { Origin: 'https://ocade.in', Authorization: 'Bearer fixture-token', 'Content-Type': 'application/json' },
    body: stream, duplex: 'half'
  } as RequestInit)

  expect((await handleProviderKeys(chunked, deps)).status).toBe(413)
  expect(pulled).toBeLessThan(10)
  expect(deps.validate).not.toHaveBeenCalled()
})
