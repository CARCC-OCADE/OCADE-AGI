import assert from 'node:assert/strict'

import { test } from 'vitest'

import { runEndpointChecks } from '../scripts/ci/production-endpoints.mjs'

function publicResponse(url) {
  if (url === 'https://ocade.in') return new Response('<html><title>OCADE · CARCC</title></html>', { headers: { 'content-type': 'text/html' } })
  if (url === 'http://ocade.in' || url === 'https://www.ocade.in') return new Response(null, { status: 308, headers: { location: 'https://ocade.in/' } })
  if (url.endsWith('/oauth/client-metadata.json')) return Response.json({
    client_id: 'https://ocade.in/oauth/client-metadata.json', grant_types: ['authorization_code']
  }, { headers: { 'x-content-type-options': 'nosniff' } })
  return new Response(null, { status: 401 })
}

test('public smoke verifies owned endpoints without credentials and does not follow redirects', async () => {
  const observed = []
  const receipt = await runEndpointChecks(async (url, init) => {
    observed.push(url)
    assert.equal(init.redirect, 'manual')
    assert.equal(new Headers(init.headers).has('authorization'), false)
    assert.equal(new Headers(init.headers).has('apikey'), false)
    if (url.endsWith('/api/jarvis/device')) {
      const headers = new Headers(init.headers)
      assert.equal(headers.get('x-ocade-protocol'), '1')
      assert.equal(headers.has('x-ocade-signature'), false)
      assert.ok(Math.abs(Date.now() - Number(headers.get('x-ocade-timestamp'))) < 300_000)
    }
    return publicResponse(url)
  })
  assert.equal(receipt.passed, true)
  assert.equal(observed.length, 6)
})

test('an unauthorized success fails protection verification without copying its body into receipts', async () => {
  const receipt = await runEndpointChecks(async url => url.includes('/api/jarvis/device')
    ? new Response('private-response-must-not-be-recorded') : publicResponse(url))
  assert.equal(receipt.passed, false)
  assert.equal(receipt.results.find(result => result.name === 'unsigned-device-refused').error, 'device_authentication_status')
  assert.equal(receipt.results.length, 6)
  assert.equal(JSON.stringify(receipt).includes('private-response-must-not-be-recorded'), false)
})

test('an oversized response is cancelled and does not prevent independent endpoint checks', async () => {
  let cancelled = false
  const receipt = await runEndpointChecks(async url => url === 'https://ocade.in' ? new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(1_048_577)) },
    cancel() { cancelled = true }
  }), { headers: { 'content-type': 'text/html' } }) : publicResponse(url))
  assert.equal(cancelled, true)
  assert.equal(receipt.results[0].error, 'response_too_large')
  assert.equal(receipt.results.at(-1).passed, true)
})
