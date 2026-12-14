import test from 'node:test'
import assert from 'node:assert/strict'
import worker from './dist/worker.mjs'
const env = { SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' }
const get = (path, config = env) => worker.fetch(new Request('https://ocade.in' + path), config)
for (const path of ['/', '/admin', '/privacy', '/contact', '/chat', '/auth/callback']) {
  test(path, async () => {
    const r = await get(path)
    assert.equal(r.status, 200)
    assert.match(r.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/)
    const page = await r.text()
    if (path === '/') {
      assert.match(page, /AGI, ASI and AGSI are not yet achieved/)
      assert.doesNotMatch(page, /<form|<input|portal\.js|data-invest|data-login/)
    }
    assert.doesNotMatch(page, /\bterms\b|data-invest|data-form="invest"/i)
  })
}
test('unknown paths return 404 and configuration fails closed', async () => {
  assert.equal((await get('/missing')).status, 404)
  assert.equal((await get('/admin', { SUPABASE_PUBLISHABLE_KEY: 'private' })).status, 503)
})
test('www, callbacks, account service and desktop KV', async () => {
  const app = { APP: { fetch: r => new Response('upstream ' + new URL(r.url).pathname) } }
  for (const path of ['/auth/callback', '/admin']) {
    assert.equal(await (await get(path, app)).text(), 'upstream ' + path.split('?')[0])
  }
  for (const path of ['/auth', '/login'])
    assert.equal((await get(path + '?next=%2Fadmin', app)).headers.get('location'), 'https://ocade.in/app?next=%2Fadmin')
  const back = await worker.fetch(
    new Request('https://ocade.in/auth/callback?code=fixture', { headers: { cookie: 'ocade_next=app' } }),
    app
  )
  assert.equal(back.headers.get('location'), 'https://ocade.in/app?code=fixture')
  assert.equal(
    (await get('/?code=fixture', app)).headers.get('location'),
    'https://ocade.in/auth/callback?code=fixture'
  )
  assert.equal((await get('/?ref=deck', app)).status, 200)
  assert.equal(
    (await worker.fetch(new Request('https://www.ocade.in/?ref=deck'), app)).headers.get('location'),
    'https://ocade.in/?ref=deck'
  )
  assert.match(
    await (await get('/home/desktop/', { ...app, HOSTED_GATEWAY_READY: 'true' })).text(),
    /assets\/index-/
  )
  for (const path of ['/terms', '/terms/', '/api/investor-interest', '/investor-leads'])
    assert.equal((await get(path, app)).status, 404)
  for (const [name, size] of [
    ['favicon.png', 32],
    ['apple-touch-icon.png', 180]
  ]) {
    const icon = Buffer.from(await (await get('/' + name)).arrayBuffer())
    assert.equal(icon.readUInt32BE(16), size)
    assert.equal(icon.readUInt32BE(20), size)
  }
})

test('the web app serves its page and fails closed without a key', async () => {
  for (const path of ['/app', '/app.js', '/app.css']) assert.equal((await get(path)).status, 200)
  assert.match(await (await get('/app')).text(), /Continue with Google/)
  assert.equal((await get('/app', {})).status, 503)
})

test('desktop paths open the web app until a hosted gateway is available', async () => {
  for (const path of [
    '/home/desktop',
    '/home/desktop/',
    '/home/desktop/assets/index.js',
    '/home/desktop/api/ws'
  ]) {
    const r = await get(path)
    assert.equal(r.status, 302)
    assert.equal(r.headers.get('location'), 'https://ocade.in/app')
  }
})
