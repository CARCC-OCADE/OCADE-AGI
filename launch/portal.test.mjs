import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import worker from './dist/worker.mjs'
import { createUniverse, createWatcher, laws } from './story/universe.js'
const env = { SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' }
const get = (path, config = env) => worker.fetch(new Request('https://ocade.in' + path), config)
for (const path of ['/', '/admin', '/privacy', '/terms', '/cookies', '/acceptable-use', '/disclaimer', '/contact', '/auth/callback']) {
  test(path, async () => {
    const r = await get(path)
    assert.equal(r.status, 200)
    assert.match(r.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/)
    const page = await r.text()
    if (path === '/') {
      assert.match(page, /Research objectives, not achievements. No system has reached any of them/)
      assert.doesNotMatch(page, /portal\.js|data-invest|data-login/)
      assert.equal(page.match(/<form/g).length, 1)
      assert.match(page, /<form class="waitlist" id="waitlist"/)
      assert.doesNotMatch(page, /See it working|gmail\.com"|caeracadane/)
      for (const id of ['market', 'now', 'roadmap', 'agi', 'asi', 'agsi', 'universe', 'team', 'invest', 'milestones']) assert.match(page, new RegExp('<section id="' + id + '"'))
      assert.match(page, /<a href="#team">Team<\/a>/)
    }
    assert.doesNotMatch(page, /data-invest|data-form="invest"/i)
    if (['/terms', '/privacy', '/cookies', '/acceptable-use', '/disclaimer'].includes(path)) {
      const title = { '/terms': 'Terms of Use', '/privacy': 'Privacy Policy', '/cookies': 'Cookie Policy', '/acceptable-use': 'Acceptable Use Policy', '/disclaimer': 'Disclaimer' }[path]
      assert.match(page, new RegExp('<h1>' + title + '</h1>'))
      assert.match(page, /CARCC Private Limited, Bengaluru, Karnataka, India/)
      assert.match(page, /Last updated /)
      assert.doesNotMatch(page, /NOTE FOR THE OWNER|lawyer in India review/)
      assert.match(page, /<nav class="toc"/)
      assert.match(page, path === '/privacy' || path === '/cookies' ? /mailto:privacy@ocade\.in/ : /mailto:legal@ocade\.in/)
      assert.doesNotMatch(page, /caeracadane|gmail\.com/)
      assert.doesNotMatch(page, /portal\.js/)
    }
  })
}
test('unknown paths return 404 and configuration fails closed', async () => {
  assert.equal((await get('/missing')).status, 404)
  assert.equal((await get('/admin', { SUPABASE_PUBLISHABLE_KEY: 'private' })).status, 503)
})
test('www, callbacks, account service and desktop KV', async () => {
  const app = { APP: { fetch: r => new Response('upstream ' + new URL(r.url).pathname) } }
  assert.equal(await (await get('/auth/callback', app)).text(), 'upstream /auth/callback')
  assert.equal((await get('/admin', app)).status, 404) // no staff session: the dashboard does not exist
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
  for (const path of ['/api/investor-interest', '/investor-leads'])
    assert.equal((await get(path, app)).status, 404)
  for (const [name, size] of [
    ['favicon.png', 32],
    ['apple-touch-icon.png', 180]
  ]) {
    const icon = Buffer.from(await (await get('/' + name)).arrayBuffer())
    assert.equal(icon.readUInt32BE(16), size)
    assert.equal(icon.readUInt32BE(20), size)
  }
  // In a tab the mark stands alone: no square behind it. Phones get a full, white one.
  const corner = async name => (await sharp(Buffer.from(await (await get('/' + name)).arrayBuffer())).ensureAlpha().raw().toBuffer()).subarray(0, 4)
  assert.equal((await corner('favicon.png'))[3], 0)
  assert.deepEqual([...(await corner('apple-touch-icon.png'))], [255, 255, 255, 255])
  const svg = await (await get('/favicon.svg')).text()
  assert.doesNotMatch(svg, /<rect/)
  assert.match(svg, /prefers-color-scheme:\s*dark/)
})

test('the web app serves its page and fails closed without a key', async () => {
  for (const path of ['/app', '/app.js', '/app.css']) assert.equal((await get(path)).status, 200)
  assert.match(await (await get('/app')).text(), /Continue with Google/)
  assert.equal((await get('/app', {})).status, 503)
})

test('landing page assets are linked by content hash and cached for a year', async () => {
  const page = await (await get('/')).text()
  const links = [...page.matchAll(/\/investor-assets\/[\w.-]+\?v=[a-f0-9]{12}/g)].map(m => m[0])
  assert.ok(links.some(l => l.includes('page.js')) && links.some(l => l.includes('world.avif')) && /<style>/.test(page))
  assert.doesNotMatch(page, /url\((?!\/investor-assets\/|"?data:|#)/)
  for (const link of new Set(links)) assert.match((await get(link)).headers.get('cache-control'), /immutable/)
  assert.match((await get(links[0].split('?')[0])).headers.get('cache-control'), /must-revalidate/)
})

test('the web app script and styles are versioned and cached for a year', async () => {
  const page = await (await get('/app')).text()
  for (const asset of ['js', 'css']) {
    const src = page.match(new RegExp(`/app\\.${asset}\\?v=[a-f0-9]{12}`))?.[0]
    assert.ok(src, `/app.${asset} is versioned`)
    assert.match((await get(src)).headers.get('cache-control'), /max-age=31536000, immutable/)
    assert.match((await get(`/app.${asset}?v=old`)).headers.get('cache-control'), /max-age=300/)
  }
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
test('offline: manifest is signed, the model needs a sign-in, the app is cross-origin isolated', async () => {
  const manifest = await (await get('/offline/manifest')).json()
  const body = JSON.parse(manifest.body)
  assert.equal(body.files.length, 2)
  assert.equal(body.files.reduce((n, f) => n + f.size, 0), 363192800)
  const { webcrypto } = await import('node:crypto')
  const key = await webcrypto.subtle.importKey(
    'spki',
    Buffer.from('MCowBQYDK2VwAyEAlnlgYhRCZftnJ2I+t72ny0Z5VYV6k3el1W76ubfgrEM=', 'base64'),
    { name: 'Ed25519' },
    false,
    ['verify']
  )
  assert.ok(await webcrypto.subtle.verify({ name: 'Ed25519' }, key, Buffer.from(manifest.signature, 'base64'), Buffer.from(manifest.body)))
  const models = { head: async () => ({ size: 10, etag: 'e' }), get: async () => ({ body: 'x' }) }
  const denied = await get('/offline/model/LFM2.5-VL-450M-Q5_K_M.gguf', { ...env, MODELS: models })
  assert.equal(denied.status, 401)
  assert.equal((await get('/offline/model/other.gguf', { ...env, MODELS: models })).status, 404)
  const app = await get('/app')
  assert.equal(app.headers.get('Cross-Origin-Embedder-Policy'), 'require-corp')
  assert.match(app.headers.get('Content-Security-Policy'), /wasm-unsafe-eval/)
  assert.match(await (await get('/sw.js')).text(), /ocade-shell-/)
  assert.match(await (await get('/offline/dl.js')).text(), /createSyncAccessHandle/)
  assert.equal(JSON.parse(await (await get('/manifest.webmanifest')).text()).start_url, '/app')
})
test('downloads route through ocade.in', async () => {
  for (const os of ['windows', 'macos', 'android'])
    assert.match((await get('/download/' + os)).headers.get('location'), /^https:\/\/github\.com\/CARCC-OCADE\/OCADE-AGI\/releases\/download\/companion-latest\//)
})
test('phone or PC comes from the hardware, not the user agent', async () => {
  const { detectDevice } = await import('./app/detect.js')
  const env = ({ coarse, fine, hover, touch, w = 400, h = 800, mobile }) => ({
    localStorage: { getItem: () => null },
    matchMedia: q => ({ matches: { '(pointer: coarse)': coarse, '(any-pointer: fine)': fine, '(any-hover: hover)': hover }[q] ?? false }),
    navigator: { maxTouchPoints: touch, userAgentData: mobile === undefined ? undefined : { mobile } },
    screen: { width: w, height: h }
  })
  assert.equal(detectDevice(env({ coarse: true, fine: false, hover: false, touch: 5, mobile: true })), 'phone')
  // "Desktop site" mode: the user agent says desktop, the hardware still says phone.
  assert.equal(detectDevice(env({ coarse: true, fine: false, hover: false, touch: 5, mobile: false })), 'phone')
  // iPad (Safari calls itself a Mac).
  assert.equal(detectDevice(env({ coarse: true, fine: false, hover: false, touch: 5, w: 820, h: 1180 })), 'phone')
  assert.equal(detectDevice(env({ coarse: false, fine: true, hover: true, touch: 0, w: 1920, h: 1080 })), 'pc')
  // Touchscreen laptop: it also has a trackpad.
  assert.equal(detectDevice(env({ coarse: true, fine: true, hover: true, touch: 10, w: 1920, h: 1080 })), 'pc')
})

test('moved addresses redirect and the docs llms.txt is served', async () => {
  for (const [path, to] of [['/chat', '/app'], ['/compare', '/docs/']]) {
    const reply = await get(path, env)
    assert.equal(reply.status, 302)
    assert.equal(new URL(reply.headers.get('location')).pathname, to)
  }
  const llms = await get('/docs/llms.txt', env)
  assert.equal(llms.status, 200)
  assert.match(await llms.text(), /^# OCADE/)
})

test('account application scripts say OCADE Control and never receive the staff cookie', async () => {
  const seen = []
  const app = {
    APP: {
      fetch: r => {
        seen.push(r.headers.get('cookie'))
        const js = new URL(r.url).pathname.startsWith('/assets/')
        return new Response(js ? 'label:`OCADE JARVIS`,hint:`JARVIS never buys`,key:`ocade:jarvis:v1`' : '<title>OCADE JARVIS</title><p>JARVIS</p>', {
          headers: { 'content-type': js ? 'text/javascript' : 'text/html', etag: 'x' }
        })
      }
    }
  }
  await worker.fetch(new Request('https://ocade.in/api/x', { headers: { cookie: 'a=1; ocade_staff=secret.token.value.here.long' } }), app)
  assert.equal(seen[0], 'a=1')
  const js = await (await get('/assets/ocade-jarvis-x.js', app)).text()
  assert.equal(js, 'label:`OCADE Control`,hint:`OCADE Control never buys`,key:`ocade:jarvis:v1`')
})
test('offline model ranges must be one aligned chunk', async () => {
  const signedIn = { ...env, MODELS: { head: async () => ({ size: 40 * 2 ** 20, etag: 'e' }), get: async () => ({ body: 'x' }) } }
  const realFetch = globalThis.fetch
  globalThis.fetch = async () => new Response('{}', { status: 200 })
  try {
    const range = value => worker.fetch(new Request('https://ocade.in/offline/model/LFM2.5-VL-450M-Q5_K_M.gguf', { headers: { authorization: 'Bearer t', range: value } }), signedIn)
    for (const bad of ['', 'bytes=1-100', 'bytes=0-' + 32 * 2 ** 20]) assert.equal((await range(bad)).status, 416, bad)
  } finally {
    globalThis.fetch = realFetch
  }
})
test('every answer is nosniff', async () => {
  for (const path of ['/', '/robots.txt', '/manifest.webmanifest', '/missing']) assert.equal((await get(path)).headers.get('X-Content-Type-Options'), 'nosniff')
})

// The waitlist endpoint: Supabase is faked, so these check the Worker's own rules.
const post = (body, headers = {}) =>
  worker.fetch(new Request('https://ocade.in/api/waitlist', { method: 'POST', headers: { origin: 'https://ocade.in', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), env)
test('waitlist: validates, screens bots and calls the Supabase function', async t => {
  const calls = []
  let reply = 'ok'
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([String(url), JSON.parse(init.body)])
    return new Response(JSON.stringify(String(url).endsWith('ocade_waitlist_count') ? 777 : reply), { headers: { 'content-type': 'application/json' } })
  })
  assert.equal((await post({ email: 'a@b.co', elapsed: 3000 }, { origin: 'https://evil.example' })).status, 403)
  assert.equal((await post({ email: 'not-an-email', elapsed: 3000 })).status, 400)
  // A filled hidden field or an instant submit looks like success but stores nothing.
  assert.equal((await post({ email: 'bot@spam.co', website: 'x', elapsed: 3000 })).status, 200)
  assert.equal((await post({ email: 'bot@spam.co', elapsed: 200 })).status, 200)
  assert.equal(calls.length, 0)
  assert.equal((await post({ email: 'Investor@Example.com ', elapsed: 3000, source: 'news.ycombinator.com' })).status, 200)
  assert.equal(calls.length, 1)
  assert.match(calls[0][0], /\/rest\/v1\/rpc\/ocade_join_waitlist$/)
  assert.equal(calls[0][1].p_email, 'Investor@Example.com')
  assert.match(calls[0][1].p_network, /^[0-9a-f]{64}$/)
  reply = 'limited'
  assert.equal((await post({ email: 'c@d.co', elapsed: 3000 })).status, 429)
  const count = await worker.fetch(new Request('https://ocade.in/api/waitlist'), env)
  assert.deepEqual(await count.json(), { count: 777 })
})
test('waitlist count stays hidden at 500 or fewer, and without configuration', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('500', { headers: { 'content-type': 'application/json' } }))
  assert.deepEqual(await (await worker.fetch(new Request('https://ocade.in/api/waitlist'), env)).json(), { count: null })
  assert.deepEqual(await (await worker.fetch(new Request('https://ocade.in/api/waitlist'), {})).json(), { count: null })
})
test('visits are counted without cookies, IP addresses or bots', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => (calls.push([String(url), JSON.parse(init.body)]), new Response('null')))
  const waits = []
  const ctx = { waitUntil: p => waits.push(p) }
  const r = await worker.fetch(new Request('https://ocade.in/?utm_source=deck&utm_campaign=seed', { headers: { referer: 'https://news.ycombinator.com/item', 'cf-connecting-ip': '203.0.113.9' } }), env, ctx)
  assert.equal(r.headers.get('set-cookie'), null)
  await Promise.all(waits)
  assert.equal(calls.length, 1)
  assert.match(calls[0][0], /ocade_record_visit$/)
  assert.deepEqual(calls[0][1], { p_path: '/', p_referrer: 'news.ycombinator.com', p_source: 'deck', p_medium: null, p_campaign: 'seed', p_country: null })
  assert.doesNotMatch(JSON.stringify(calls[0][1]), /203\.0\.113/)
  await worker.fetch(new Request('https://ocade.in/', { headers: { 'user-agent': 'Googlebot/2.1' } }), env, ctx)
  await Promise.all(waits)
  assert.equal(calls.length, 1)
})
test('every page turns off what OCADE never uses and keeps the rest to this site', async () => {
  for (const path of ['/', '/what-leaves', '/canvas']) {
    const policy = (await get(path)).headers.get('permissions-policy')
    assert.match(policy, /microphone=\(self\).*geolocation=\(self\)/)
    assert.match(policy, /usb=\(\).*payment=\(\).*serial=\(\)/)
  }
})

test('the watcher works out a law from places alone', () => {
  for (const [name, make] of Object.entries(laws)) {
    const law = make(), universe = createUniverse(210, 1.6), watcher = createWatcher(universe)
    const { x, v } = universe
    const shake = () => {
      for (let k = 0; k < v.length; k++) v[k] += (Math.random() + Math.random() - 1) * 0.3
      watcher.blink()
    }
    shake()
    for (let i = 1; i <= 300; i++) {
      universe.step(law, x, v)
      watcher.look(x, 2)
      if (i % 100 === 0) shake() // a universe at rest shows nothing about its law
    }
    watcher.think()
    assert.ok(watcher.match(law) > 0.85, `${name}: ${watcher.match(law)}`)
  }
})
