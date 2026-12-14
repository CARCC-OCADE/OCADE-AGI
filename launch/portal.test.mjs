import test from 'node:test'
import assert from 'node:assert/strict'
import worker from './dist/worker.mjs'
const env = { SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' }
const get = (path, config = env) => worker.fetch(new Request('https://ocade.in' + path), config)
for (const path of ['/', '/admin', '/privacy', '/terms', '/contact', '/chat', '/login', '/auth/callback']) {
  test(path, async () => {
    const r = await get(path)
    assert.equal(r.status, 200)
    assert.match(r.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/)
    const page = await r.text()
    assert.match(page, /Investing\? Request the deck/)
    if (path === '/') assert.match(page, /AGI \/ ASI \/ AGSI are not achieved\./)
  })
}
test('unknown paths return 404 and configuration fails closed', async () => {
  assert.equal((await get('/missing')).status, 404)
  assert.equal((await get('/', { SUPABASE_PUBLISHABLE_KEY: 'private' })).status, 503)
})
