import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterAll, beforeAll, expect, test, vi } from 'vitest'

import { ProviderCredentials } from '../supabase/functions/ocade-intelligence/provider-credentials'
import { handleProviderKeys, type KeyDependencies } from '../supabase/functions/ocade-provider-keys/handler'
import { allowedEndpoint, probeProvider, type Transport } from '../supabase/functions/ocade-provider-keys/providers'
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
    readStored: vi.fn(async () => key), save: vi.fn(async () => undefined), remove: vi.fn(async () => undefined),
    validate: vi.fn(async () => 'valid' as const), ...overrides }
}

/** Real HTTP on loopback, reached only through an injected transport; production never allows loopback endpoints. */
const fakeKeys: Record<string, { status: number; body?: unknown; location?: string }> = {
  'fixture-valid-key-0000000000': { status: 200, body: { data: [{ id: 'model-a' }, { id: 'model-b' }] } },
  'fixture-revoked-key-000000000': { status: 401 },
  'fixture-quota-key-0000000000': { status: 429 },
  'fixture-outage-key-0000000000': { status: 500 },
  'fixture-redirect-key-00000000': { status: 302, location: 'http://169.254.169.254/latest/meta-data/' }
}
const seen: { path: string; authorization?: string }[] = []
let fake: Server
let port: number

beforeAll(async () => {
  fake = createServer((incoming: IncomingMessage, outgoing: ServerResponse) => {
    const bearer = incoming.headers.authorization ?? ''
    const keyValue = bearer.replace(/^Bearer /, '')
    seen.push({ path: incoming.url ?? '', authorization: bearer })
    if (incoming.url === '/v1/models' && fakeKeys[keyValue]) {
      const scripted = fakeKeys[keyValue]
      outgoing.writeHead(scripted.status, { 'Content-Type': 'application/json', ...(scripted.location ? { Location: scripted.location } : {}) })
      outgoing.end(scripted.body === undefined ? '' : JSON.stringify(scripted.body))

      return
    }
    outgoing.writeHead(404); outgoing.end()
  })
  await new Promise<void>(resolve => fake.listen(0, '127.0.0.1', resolve))
  port = (fake.address() as AddressInfo).port
})

afterAll(async () => { await new Promise<void>(resolve => fake.close(() => resolve())) })

/** Keeps the production policy on the public-looking URL while the bytes reach the fake provider. */
function loopback(): Transport {
  return (url, init) => fetch(url.replace('https://provider.example', `http://127.0.0.1:${port}`), init)
}

const compatible = (overrides: Record<string, unknown> = {}) => ({ provider: 'openai_compatible' as const, key: 'fixture-valid-key-0000000000', baseUrl: 'https://provider.example/v1', model: 'model-a', ...overrides })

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

test('a test action checks a candidate without storing it or echoing the key', async () => {
  const deps = dependencies({ validate: vi.fn(async () => 'valid' as const) })
  const response = await handleProviderKeys(request('POST', { action: 'test', provider: 'openai_compatible', key, baseUrl: 'https://provider.example/v1', model: 'model-a' }), deps)
  const body = await response.text()

  expect(response.status).toBe(200)
  expect(JSON.parse(body)).toEqual({ result: 'valid' })
  expect(body).not.toContain(key)
  expect(deps.validate).toHaveBeenCalledWith({ provider: 'openai_compatible', key, baseUrl: 'https://provider.example/v1', model: 'model-a' })
  expect(deps.save).not.toHaveBeenCalled()
})

test('test-saved checks the stored key the gateway uses and reports absence without a key', async () => {
  const deps = dependencies({ validate: vi.fn(async () => 'quota' as const) })
  const response = await handleProviderKeys(request('POST', { action: 'test-saved' }), deps)

  expect(await response.json()).toEqual({ result: 'quota' })
  expect(deps.readStored).toHaveBeenCalledWith('account-a')
  expect(deps.validate).toHaveBeenCalledWith({ provider: 'google', key })

  const none = dependencies({ readStored: vi.fn(async () => null) })
  expect(await (await handleProviderKeys(request('POST', { action: 'test-saved' }), none)).json()).toEqual({ result: 'not_configured' })
  expect(none.validate).not.toHaveBeenCalled()
})

test('saving refuses any provider other than Gemini and never stores it under the Gemini slot', async () => {
  const deps = dependencies()
  const response = await handleProviderKeys(request('POST', { key, provider: 'openai_compatible' }), deps)

  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: 'provider_unsupported' })
  expect(deps.validate).not.toHaveBeenCalled()
  expect(deps.save).not.toHaveBeenCalled()
})

test.each([
  ['missing provider', { action: 'test', key, baseUrl: 'https://provider.example/v1' }],
  ['malformed key', { action: 'test', provider: 'google', key: 'short' }],
  ['unknown action', { action: 'export', key }],
  ['malformed model', { action: 'test', provider: 'openai_compatible', key, model: 'bad model!' }]
])('a test request with %s is refused before any provider call', async (_label, body) => {
  const deps = dependencies()
  const response = await handleProviderKeys(request('POST', body), deps)

  expect(response.status).toBe(400)
  expect(deps.validate).not.toHaveBeenCalled()
})

test.each([
  'http://provider.example/v1',
  'https://127.0.0.1/v1',
  'https://0x7f.1/v1',
  'https://[::1]/v1',
  'https://localhost/v1',
  'https://intranet/v1',
  'https://metadata.google.internal/v1',
  'https://169.254.169.254/latest',
  'https://user:pass@provider.example/v1',
  'https://provider.example/v1?leak=1'
])('endpoint %s is refused and never contacted', async baseUrl => {
  const transport = vi.fn<Transport>(async () => new Response('{}'))
  expect(await probeProvider(compatible({ baseUrl }), transport)).toBe('endpoint_refused')
  expect(transport).not.toHaveBeenCalled()
  expect(allowedEndpoint(baseUrl)).toBeNull()
})

test('a public https endpoint is allowed and its key travels only as a bearer header', async () => {
  const transport = vi.fn<Transport>(async () => new Response('{"data":[{"id":"model-a"}]}', { status: 200 }))
  expect(await probeProvider(compatible(), transport)).toBe('valid')
  const [url, init] = transport.mock.calls[0]
  expect(url).toBe('https://provider.example/v1/models')
  expect(url).not.toContain(key)
  expect(new Headers(init.headers).get('Authorization')).toBe('Bearer fixture-valid-key-0000000000')
  expect(init.redirect).toBe('error')
})

test('a local fake provider classifies each real HTTP outcome without echoing the key', async () => {
  const outcomes: [string, Record<string, unknown>, string][] = [
    ['valid', {}, 'valid'],
    ['model missing from listing', { model: 'missing-model' }, 'model_unavailable'],
    ['revoked', { key: 'fixture-revoked-key-000000000' }, 'invalid'],
    ['quota', { key: 'fixture-quota-key-0000000000' }, 'quota'],
    ['outage', { key: 'fixture-outage-key-0000000000' }, 'unavailable'],
    ['wrong path', { baseUrl: 'https://provider.example/missing' }, 'endpoint_not_found'],
    ['redirect never followed', { key: 'fixture-redirect-key-00000000' }, 'unreachable']
  ]

  for (const [label, overrides, expected] of outcomes) {
    expect(await probeProvider(compatible(overrides as never), loopback()), label).toBe(expected)
  }
  expect(seen.every(entry => entry.path === '/v1/models' || entry.path === '/missing/models')).toBe(true)
  expect(seen.some(entry => entry.authorization === 'Bearer fixture-valid-key-0000000000')).toBe(true)
})

test('a transport failure that carries the key is reported as a category only', async () => {
  const transport: Transport = async () => { throw new Error(key) }
  expect(await probeProvider({ provider: 'google', key }, transport)).toBe('unreachable')
})

test('Gemini probes keep the key in the header and map a missing pinned model distinctly', async () => {
  const seenUrls: string[] = []
  const ok: Transport = async (url, init) => { seenUrls.push(url); expect(new Headers(init.headers).get('x-goog-api-key')).toBe(key); return new Response('{}', { status: 200 }) }
  expect(await probeProvider({ provider: 'google', key }, ok)).toBe('valid')
  expect(seenUrls[0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite')
  expect(seenUrls[0]).not.toContain(key)
  expect(await probeProvider({ provider: 'google', key }, async () => new Response('{}', { status: 404 }))).toBe('model_unavailable')
  expect(await probeProvider({ provider: 'google', key }, async () => new Response('{}', { status: 400 }))).toBe('invalid')
})
