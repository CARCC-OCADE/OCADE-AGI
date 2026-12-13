import { expect, test } from 'vitest'

import worker from '../apps/oauth-metadata/worker.mjs'

const endpoint = 'https://ocade.in/oauth/client-metadata.json'

test('publishes the self-identifying OAuth document directly as public JSON', async () => {
  const response = worker.fetch(new Request(endpoint))
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8')
  expect(response.headers.get('location')).toBeNull()
  expect(response.headers.get('cache-control')).toBe('public, max-age=300')
  const document = await response.json()
  expect(document.client_id).toBe(endpoint)
  expect(document.client_name).toBe('OCADE')
  expect(document.token_endpoint_auth_method).toBe('none')
  expect(document.redirect_uris).toContain('http://127.0.0.1:27890/callback')
})

test('supports HEAD and refuses writes or another application route', async () => {
  const head = worker.fetch(new Request(endpoint, { method: 'HEAD' }))
  expect(head.status).toBe(200)
  expect(await head.text()).toBe('')
  const write = worker.fetch(new Request(endpoint, { method: 'POST', body: 'untrusted' }))
  expect(write.status).toBe(405)
  expect(write.headers.get('allow')).toBe('GET, HEAD')
  expect(worker.fetch(new Request('https://ocade.in/')).status).toBe(404)
  expect(worker.fetch(new Request('https://example.com/oauth/client-metadata.json')).status).toBe(404)
})
