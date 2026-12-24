// Offline chat: the model is read from the private R2 bucket for signed-in users only, in 16 MiB
// ranges that Cloudflare's edge cache keeps close to them; the engine is wllama, pinned and proxied.
const SUPABASE = 'https://sazhgaisyhkdbrooycdv.supabase.co'
const ISOLATED = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' }
// style-src allows inline styles: the code editor (CodeMirror) injects its theme as <style> and style attributes.
// Styles cannot run code, and img-src/font-src stay same-origin, so CSS cannot send data anywhere.
const APP_CSP =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self' https://sazhgaisyhkdbrooycdv.supabase.co wss://sazhgaisyhkdbrooycdv.supabase.co https://api.github.com; manifest-src 'self'; frame-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
// The canvas frame (app/canvas.js): loaded sandboxed without allow-same-origin, it renders the page the app
// posts to it. Its own policy allows inline code but no network, so a page cannot send anything anywhere.
// MADEE sends libraries (three.js) as text with an import map, since this frame cannot fetch anything.
// The policy has no word for peer connections, which could carry data out, so they are taken away before the page is
// written. A frame inside the page would have fresh ones: it is removed before it can load.
const CANVAS_HTML = `<!doctype html><meta charset="utf-8"><script>(() => {
  const { apply } = Reflect, { defineProperty } = Object, { observe } = MutationObserver.prototype, { remove, querySelectorAll, attachShadow } = Element.prototype
  const { querySelectorAll: inRoot } = DocumentFragment.prototype, each = Array.prototype.forEach
  const fix = (o, k, value) => { if (o && k in o) defineProperty(o, k, { value, writable: false, configurable: false }) }
  for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection', 'RTCIceGatherer', 'WebTransport']) fix(window, k)
  const FRAMES = 'iframe, frame, object, embed, fencedframe'
  const clean = root => apply(each, apply(root === document ? Document.prototype.querySelectorAll : inRoot, root, [FRAMES]), [f => apply(remove, f, [])])
  const watch = root => { apply(observe, new Watcher(() => clean(root)), [root, { childList: true, subtree: true }]) }
  const Watcher = MutationObserver
  watch(document)
  fix(Element.prototype, 'attachShadow', function (init) { const root = apply(attachShadow, this, [init]); watch(root); return root })
  for (const o of [Element.prototype, ShadowRoot.prototype]) fix(o, 'setHTMLUnsafe')
  fix(Document, 'parseHTMLUnsafe')
})()
addEventListener('message', e => {
  if (e.source !== parent || typeof e.data?.html !== 'string') return
  const libs = e.data.libs || {}, url = {}, imports = {}
  for (const k in libs) url[k] = URL.createObjectURL(new Blob([libs[k]], { type: 'text/javascript' }))
  for (const [spec, k] of Object.entries(e.data.imports || {})) if (url[k]) imports[spec] = url[k]
  const map = Object.keys(imports).length ? '<script type="importmap">' + JSON.stringify({ imports }) + '<' + '/script>' : ''
  document.open(); document.write(map + e.data.html.replace(/shadowroot/gi, 'data-shadowroot')); document.close()
}, { once: true })</script>`
const CANVAS_CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; sandbox allow-scripts allow-modals"
// The docs link /docs/llms.txt (the llms.txt convention): a short map of the site for coding agents.
const LLMS_TXT = `# OCADE

> OCADE is a personal AI agent by CARCC: one agent core across a CLI, a TUI, a desktop app, a web app and messaging platforms.

- [Documentation](https://ocade.in/docs/): install, configure and extend OCADE with plugins and skills
- [Web app](https://ocade.in/app): chat online or offline, and control your computers and phones
- [Privacy](https://ocade.in/privacy)
`
const MODEL_PREFIX = 'models/lfm25-vl-450m-q5/'
const MODEL_FILES = new Set(['LFM2.5-VL-450M-Q5_K_M.gguf', 'mmproj-LFM2.5-VL-450m-Q8_0.gguf'])
const ENGINE = {
  'ocade.wasm': 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.0.0/esm/wasm/wllama.wasm',
  'ocade-compat.wasm': 'https://cdn.jsdelivr.net/npm/@wllama/wllama-compat@4.0.0/wasm/wllama.wasm'
}
const RELEASES = 'https://github.com/CARCC-OCADE/OCADE-AGI/releases/download/companion-latest/'
// SHA-256 of the Android release key's certificate (public). Empty until the owner has made the key: apps/android/README.md.
const ANDROID_KEYS = []
const DOWNLOADS = {
  '/download/windows': RELEASES + 'OCADE-Companion-Windows.exe',
  '/download/macos': RELEASES + 'OCADE-Companion-macOS.zip',
  '/download/android': RELEASES + 'OCADE-Android.apk'
}
/** SHA256SUMS of the current downloads, as { file: hash }. The Connect screen shows it beside each download. */
async function checksums() {
  const response = await fetch(RELEASES + 'SHA256SUMS', { cf: { cacheTtl: 300 } }).catch(() => null)
  const text = response?.ok ? await response.text() : ''
  const sums = Object.fromEntries([...text.matchAll(/^([0-9a-f]{64}) [ *]([\w.-]+)$/gm)].map(([, hash, file]) => [file, hash]))
  return Response.json(sums, { status: response?.ok ? 200 : 503, headers: { 'cache-control': response?.ok ? 'public, max-age=300' : 'no-store', 'x-content-type-options': 'nosniff' } })
}
const shortcutIcon = [{ src: '/investor-assets/icon-192.png', sizes: '192x192', type: 'image/png' }]
const webManifest = JSON.stringify({
  id: '/app',
  name: 'OCADE',
  short_name: 'OCADE',
  description: 'Chat with OCADE and give your computer and phone tasks.',
  start_url: '/app',
  scope: '/',
  display: 'standalone',
  launch_handler: { client_mode: 'navigate-existing' },
  categories: ['productivity'],
  shortcuts: [
    { name: 'New chat', url: '/app#/online', icons: shortcutIcon },
    { name: 'New task', url: '/app#/control', icons: shortcutIcon },
    { name: 'Stop', description: 'Stop every task now', url: '/app#/stop', icons: shortcutIcon }
  ],
  share_target: { action: '/share-target', method: 'POST', enctype: 'multipart/form-data',
    params: { title: 'title', text: 'text', url: 'url', files: [{ name: 'files', accept: ['image/*', 'application/pdf', 'text/*', '.docx', '.xlsx', '.pptx', '.csv'] }] } },
  // Web apps may only register names that start with web+; ocade:// belongs to the Companion and the Android app.
  protocol_handlers: [{ protocol: 'web+ocade', url: '/app?open=%s' }],
  background_color: '#070b0a',
  theme_color: '#070b0a',
  icons: [
    { src: '/investor-assets/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
    { src: '/investor-assets/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }
  ]
})
const signedIn = new Map()
/** True when the bearer token belongs to a signed-in OCADE user; answers are remembered for 5 minutes. */
// One answer for every missing page, /admin included, so a refusal looks like any other unknown path.
const notFound = () =>
  new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found · OCADE</title><p>Page not found. <a href="/">Return home</a></p>', {
    status: 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
  })

async function isSignedIn(request, env) {
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token || token.length > 4096) return false
  const seen = signedIn.get(token)
  if (seen && seen > Date.now()) return true
  const r = await fetch(SUPABASE + '/auth/v1/user', { headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + token } })
  if (!r.ok) return false
  if (signedIn.size > 5000) signedIn.clear()
  signedIn.set(token, Date.now() + 300_000)
  return true
}
/** True when the ocade_staff cookie holds the session of a staff member or the owner. */
async function isStaff(request, env) {
  const token = /(?:^|;\s*)ocade_staff=([\w.-]{20,4096})/.exec(request.headers.get('cookie') || '')?.[1]
  if (!token) return false
  const r = await fetch(SUPABASE + '/rest/v1/rpc/ocade_my_staff', {
    method: 'POST',
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: '{}'
  })
  return r.ok && (await r.json()).length > 0
}
async function serveModelRange(request, env, ctx, name) {
  if (!env.MODELS) return new Response('Offline model storage is not configured', { status: 503 })
  if (!(await isSignedIn(request, env))) return new Response('Sign in to download the offline model', { status: 401 })
  const head = await env.MODELS.head(MODEL_PREFIX + name)
  if (!head) return new Response(null, { status: 404 })
  const size = head.size
  const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') || '')
  // One aligned 16 MiB chunk per request, as the downloader asks: whole-file or odd ranges would buffer
  // hundreds of MB in the Worker and fill the edge cache with one-off entries.
  const CHUNK = 16 * 2 ** 20
  const start = match ? Number(match[1]) : -1
  const end = Math.min(start + CHUNK - 1, size - 1)
  if (!match || start % CHUNK || start >= size || (match[2] && Number(match[2]) !== end))
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  const headers = {
    'Content-Type': 'application/octet-stream',
    'Cache-Control': 'private, no-store',
    'Accept-Ranges': 'bytes',
    'Content-Range': `bytes ${start}-${end}/${size}`,
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin'
  }
  // The edge cache key has no token in it: the check above already decided who may read.
  const key = new Request(`https://ocade.in/__model-cache/${head.etag}/${name}/${start}-${end}`)
  const cache = caches.default
  const hit = await cache.match(key)
  if (hit) return new Response(hit.body, { status: 206, headers })
  const object = await env.MODELS.get(MODEL_PREFIX + name, { range: { offset: start, length: end - start + 1 } })
  if (!object) return new Response(null, { status: 404 })
  const bytes = await new Response(object.body).arrayBuffer()
  ctx?.waitUntil?.(cache.put(key, new Response(bytes, { headers: { 'Cache-Control': 'public, max-age=2592000' } })))
  return new Response(bytes, { status: 206, headers })
}
async function serveOffline(request, env, url, ctx) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
  const name = decodeURIComponent(url.pathname.split('/').pop())
  if (url.pathname === '/offline/manifest')
    return new Response(offlineManifest, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...ISOLATED } })
  if (url.pathname === '/offline/dl.js')
    return new Response(dlJs, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', ...ISOLATED } })
  if (url.pathname.startsWith('/offline/model/') && MODEL_FILES.has(name)) return serveModelRange(request, env, ctx, name)
  if (url.pathname.startsWith('/offline/engine/') && Object.hasOwn(ENGINE, name)) {
    const upstream = await fetch(ENGINE[name], { cf: { cacheEverything: true, cacheTtl: 31536000 } })
    if (!upstream.ok) return new Response('Engine unavailable', { status: 502 })
    return new Response(upstream.body, {
      headers: { 'content-type': 'application/wasm', 'cache-control': 'public, max-age=31536000, immutable', ...ISOLATED }
    })
  }
  return new Response(null, { status: 404 })
}
/**
 * The account application still names its computer-control page JARVIS; on ocade.in it is OCADE Control.
 * Only upper-case display text is renamed, so identifiers, storage keys and routes in its code keep working.
 */
async function rebrand(path, response) {
  const type = response.headers.get('content-type') || ''
  const page = path === '/ocade-jarvis' && type.includes('text/html')
  const script = path.startsWith('/assets/') && type.includes('javascript')
  if (!response.ok || !(page || script)) return response
  const text = (await response.text()).replaceAll('OCADE JARVIS', 'OCADE Control').replace(/\bJARVIS\b/g, 'OCADE Control')
  const headers = new Headers(response.headers)
  for (const name of ['content-length', 'etag', 'content-encoding']) headers.delete(name)
  return new Response(text, { status: response.status, statusText: response.statusText, headers })
}
// Production uses the existing account application for identity, callbacks and admin.
const desktopRoot = '/home/desktop/'
const media = {
  js: 'text/javascript',
  css: 'text/css',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  png: 'image/png',
  jpg: 'image/jpeg',
  avif: 'image/avif',
  webp: 'image/webp',
  json: 'application/json',
  svg: 'image/svg+xml'
}
async function serveDesktop(request, env, name) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
  const head = request.method === 'HEAD'
  if (!name || name === 'index.html')
    return new Response(head ? null : desktopIndex, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self' wss://ocade.in; frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
      }
    })
  if (!Object.hasOwn(files, name)) return new Response(null, { status: 404 })
  const [gzip, ranges] = files[name]
  const headers = {
    'Content-Type': media[name.split('.').pop()] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': name.startsWith('assets/') ? 'public,max-age=31536000,immutable' : 'public,max-age=600',
    Vary: 'Accept-Encoding'
  }
  if (head) return new Response(null, { headers })
  const parts = await Promise.all(
    ranges.map(async ([i, start, length]) => {
      const bytes = await env.BUNDLE.get(packs[i], { type: 'arrayBuffer', cacheTtl: 86400 })
      if (!bytes || bytes.byteLength < start + length) throw Error('Incomplete desktop bundle')
      return new Uint8Array(bytes, start, length)
    })
  )
  const body = new Blob(parts).stream()
  if (gzip && /\bgzip\b/i.test(request.headers.get('accept-encoding') || '')) {
    headers['Content-Encoding'] = 'gzip'
    return new Response(body, { headers, encodeBody: 'manual' })
  }
  return new Response(gzip ? body.pipeThrough(new DecompressionStream('gzip')) : body, { headers })
}
async function docs(request, env, url) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
  if (url.pathname === '/docs') return Response.redirect(url.origin + '/docs/' + url.search, 308)
  let key
  try {
    key = decodeURIComponent(url.pathname.slice(1))
  } catch {
    return new Response(null, { status: 400 })
  }
  if (key.split('/').some(x => x === '..' || x === '.') || new TextEncoder().encode(key).length > 495)
    return new Response(null, { status: 404 })
  const options = key.endsWith('/') ? [key + 'index.html'] : [key, key + '.html', key + '/index.html']
  const index = await env.DOCS.get('site:index', { type: 'json', cacheTtl: 60 })
  if (!index) return new Response('Documentation pending publication', { status: 404 })
  for (const path of options) {
    if (!Object.hasOwn(index, path)) continue
    const [pack, start, size, mime, gzip] = index[path]
    const buffer = await env.DOCS.get(pack, { type: 'arrayBuffer', cacheTtl: 3600 })
    if (!buffer) throw Error('Incomplete documentation bundle')
    const value = new Blob([new Uint8Array(buffer, start, size)]).stream()
    const metadata = { mime, gzip }
    const headers = {
      'Content-Type': metadata?.mime || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public,max-age=300',
      Vary: 'Accept-Encoding'
    }
    if (request.method === 'HEAD') return new Response(null, { headers })
    if (metadata?.gzip && /\bgzip\b/i.test(request.headers.get('accept-encoding') || '')) {
      headers['Content-Encoding'] = 'gzip'
      return new Response(value, { headers, encodeBody: 'manual' })
    }
    return new Response(metadata?.gzip ? value.pipeThrough(new DecompressionStream('gzip')) : value, { headers })
  }
  return new Response('Documentation page not found', { status: 404 })
}
function serveApp(request, env, path, url) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
  const key = env.SUPABASE_PUBLISHABLE_KEY ?? ''
  if (path === '/app' && !/^sb_publishable_[\w-]+$/.test(key))
    return new Response('Site configuration required', { status: 503 })
  const [type, body] = {
    '/app': ['text/html; charset=utf-8', () => appHtml(key, appVersion)],
    '/app.js': ['text/javascript; charset=utf-8', () => appJs],
    '/app-engine.js': ['text/javascript; charset=utf-8', () => engineJs],
    '/app-pdf.js': ['text/javascript; charset=utf-8', () => pdfJs],
    '/app-code.js': ['text/javascript; charset=utf-8', () => codeJs],
    '/app-lib/three.js': ['text/javascript; charset=utf-8', () => libJs.three],
    '/app-lib/three-addons.js': ['text/javascript; charset=utf-8', () => libJs['three/addons']],
    '/app.css': ['text/css; charset=utf-8', () => appCss],
    '/ocade-skin.css': ['text/css; charset=utf-8', () => skinCss]
  }[path]
  return new Response(request.method === 'HEAD' ? null : body(), {
    headers: {
      'Content-Type': type,
      'Cache-Control': path === '/app' ? 'no-store'
        : url?.searchParams.get('v') === appVersion ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      ...ISOLATED,
      'Content-Security-Policy': APP_CSP
    }
  })
}
// A chat someone shared (app.js shareConversation): read-only, rendered on the server, no scripts at all.
const escapeHtml = t => String(t).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
async function sharedPage(request, id) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
  const notFound = () => new Response('<!doctype html><title>Not found</title><p>This shared chat does not exist or was deleted.</p>', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } })
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(id)) return notFound()
  const r = await fetch(SUPABASE + '/functions/v1/ocade-app/shared', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
  if (!r.ok) return notFound()
  const chat = await r.json()
  const turns = (chat.messages || []).map(m => `<article class="${m.role === 'assistant' ? 'ai' : 'you'}"><h2>${m.role === 'assistant' ? 'OCADE' : 'Question'}</h2><div>${escapeHtml(m.text)}</div></article>`).join('')
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${escapeHtml(chat.title)} · OCADE</title><style>
:root{color-scheme:light dark;--fg:#16161d;--muted:#6b6b76;--line:#e7e7ee;--bg:#fbfbfd;--you:#eef0ff}
@media (prefers-color-scheme:dark){:root{--fg:#ececf1;--muted:#9a9aa6;--line:#2a2a33;--bg:#0e0e12;--you:#1b1d33}}
body{margin:0;font:16px/1.65 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:760px;margin:0 auto;padding:40px 20px 80px}header{border-bottom:1px solid var(--line);margin-bottom:24px;padding-bottom:16px}
header a{color:inherit;font-weight:700;text-decoration:none}h1{font-size:1.6rem;margin:.4rem 0}small{color:var(--muted)}
article{margin:18px 0;padding:14px 18px;border-radius:14px}article.you{background:var(--you)}h2{font-size:.8rem;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:0 0 6px}
article div{white-space:pre-wrap;overflow-wrap:anywhere}footer{margin-top:40px;color:var(--muted)}footer a{color:inherit}
</style></head><body><main><header><a href="/">OCADE</a><h1>${escapeHtml(chat.title)}</h1><small>Shared ${escapeHtml(new Date(chat.created_at).toDateString())} · read-only</small></header>
${turns}<footer>Made with OCADE. <a href="/app">Start your own chat</a></footer></main></body></html>`
  return new Response(request.method === 'HEAD' ? null : html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60',
    'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } })
}
// While only the landing page is open (config.mjs), these addresses answer; everything else leads to it.
const OPEN = new Set(['/', '/api/waitlist', '/privacy', '/terms', '/cookies', '/acceptable-use', '/disclaimer', '/what-leaves', '/robots.txt', '/sitemap.xml',
  '/favicon.ico', '/favicon.png', '/favicon.svg', '/apple-touch-icon.png', '/.well-known/security.txt'])
// A browser that has used the app keeps a copy of it. Its next look for an update takes that copy away and shows the landing
// page. What the person made, and the downloaded offline model, stay in the browser.
const CLOSED_SW = `addEventListener('install', () => skipWaiting())
addEventListener('activate', e => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('ocade-shell-')) await caches.delete(key)
  await registration.unregister()
  for (const page of await clients.matchAll({ type: 'window' })) await page.navigate('/').catch(() => {})
})()))`
function closed(request, path) {
  if (path === '/sw.js') return new Response(CLOSED_SW, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'service-worker-allowed': '/' } })
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 404 })
  return new Response(null, { status: 302, headers: { location: '/', 'cache-control': 'no-store' } })
}
async function routeSite(request, env, url, ctx) {
  const path = url.pathname
  if (url.hostname === 'www.ocade.in') {
    url.hostname = 'ocade.in'
    return Response.redirect(url.href, 308)
  }
  if (LANDING_ONLY && !OPEN.has(path) && !path.startsWith('/investor-assets/')) return closed(request, path)
  if (/^\/(investor-leads|api\/investor-interest)(\/|$)/i.test(path))
    return new Response(null, { status: 404 })
  if (path === '/mcp') return toolkit(request)
  // A service returns here after sign-in. The code moves behind the #, where it reaches no log and no referrer;
  // the signed-in app finishes the exchange (plugin-finish), so this page alone can do nothing with it.
  if (path === '/plugins/callback') {
    const back = new URLSearchParams()
    for (const k of ['code', 'state', 'iss']) if (url.searchParams.get(k)) back.set(k, url.searchParams.get(k).slice(0, 4000))
    if (!back.get('state')) back.set('state', '-')
    return new Response(null, { status: 302, headers: { location: url.origin + '/app#/apps/connected?' + back, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } })
  }
  if (path === '/api/waitlist') return waitlist(request, env, url, SUPABASE)
  if (path === '/home' || path === '/home/') return Response.redirect(url.origin + '/', 302)
  // The web app. Google sign-ins started there come back through /auth/callback with this cookie.
  if (path === '/auth/callback' && /(?:^|;\s*)ocade_next=app(?:;|$)/.test(request.headers.get('cookie') || ''))
    return new Response(null, {
      status: 302,
      headers: {
        Location: url.origin + '/app' + url.search,
        'Set-Cookie': 'ocade_next=; Path=/; Max-Age=0; Secure; SameSite=Lax',
        'Cache-Control': 'no-store'
      }
    })
  // One sign-in page for the whole site; it returns to `next` afterwards.
  if (path === '/auth' || path === '/auth/' || path === '/login')
    return Response.redirect(url.origin + '/app' + url.search, 302)
  if (path === '/app/' || path === '/app.html') return Response.redirect(url.origin + '/app' + url.search, 308)
  if (path.startsWith('/s/')) return sharedPage(request, path.slice(3))
  if (path === '/canvas')
    // cross-origin: the frame has no origin of its own, so Firefox refuses it under same-origin. It is an empty page
    // and frame-ancestors still lets only this site show it.
    return new Response(request.method === 'HEAD' ? null : CANVAS_HTML, { headers: { 'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': CANVAS_CSP, ...ISOLATED, 'Cross-Origin-Resource-Policy': 'cross-origin' } })
  if (['/app', '/app.js', '/app-engine.js', '/app-pdf.js', '/app-code.js', '/app-lib/three.js', '/app-lib/three-addons.js', '/app.css', '/ocade-skin.css'].includes(path)) return serveApp(request, env, path, url)
  if (path.startsWith('/offline/')) return serveOffline(request, env, url, ctx)
  if (path === '/manifest.webmanifest' || path === '/site.webmanifest') // the second is the old address, still in saved pages
    return new Response(webManifest, { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=300' } })
  // Tells Android that the OCADE app and this site belong together, so the app shows ocade.in/app without an address bar.
  if (path === '/.well-known/assetlinks.json')
    return Response.json(ANDROID_KEYS.map(key => ({ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'in.ocade.bubble', sha256_cert_fingerprints: [key] } })), { headers: { 'cache-control': 'public, max-age=300' } })
  if (path === '/download/checksums.json') return checksums()
  // The service worker answers this inside the installed app; without it only the text of the share is lost.
  if (path === '/share-target') return Response.redirect(url.origin + '/app#/online', 303)
  if (Object.hasOwn(DOWNLOADS, path)) return Response.redirect(DOWNLOADS[path], 302)
  // The desktop experience on the web is /app until a hosted gateway serves the KV bundle.
  if (
    env.HOSTED_GATEWAY_READY !== 'true' &&
    (path.startsWith(desktopRoot) || ['/home/desktop', '/enter', '/desktop', '/home/app'].includes(path))
  )
    return Response.redirect(url.origin + '/app', 302)
  if (path === '/home/desktop' || path === '/enter' || path === '/desktop' || path === '/home/app')
    return Response.redirect(url.origin + desktopRoot + url.search, 302)
  if (path.startsWith(desktopRoot)) return serveDesktop(request, env, path.slice(desktopRoot.length))
  if (path === '/.well-known/security.txt')
    return new Response(securityText, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
  if (path === '/sw.js')
    return new Response(swJs, {
      headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'service-worker-allowed': '/', ...ISOLATED }
    })
  // Old and linked addresses that have moved: the chat is the app, the comparison lives in the docs.
  if (path === '/chat') return Response.redirect(url.origin + '/app' + url.search, 302)
  if (path === '/compare') return Response.redirect(url.origin + '/docs/', 302)
  if (path === '/docs/llms.txt' || path === '/docs/llms-full.txt')
    return new Response(LLMS_TXT, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } })
  if (env.DOCS && (path === '/docs' || path.startsWith('/docs/'))) return docs(request, env, url)
  if (!env.APP) return
  if (path === '/') {
    if (['code', 'error', 'token_hash', 'access_token'].some(k => url.searchParams.has(k)))
      return Response.redirect(url.origin + '/auth/callback' + url.search, 302)
    return
  }
  if (
    ['/privacy', '/terms', '/cookies', '/acceptable-use', '/disclaimer', '/what-leaves', '/robots.txt', '/sitemap.xml'].includes(path) ||
    path === '/portal.css' ||
    path.startsWith('/investor-assets/') ||
    ['/favicon.ico', '/favicon.png', '/favicon.svg', '/apple-touch-icon.png'].includes(path)
  )
    return
  if (path === '/portal.js') return new Response(null, { status: 404 })
  if (path === '/contact') return Response.redirect(url.origin + '/#invest', 302)
  if (/^\/marketplace(?:\/|$)/.test(path))
    return Response.redirect(url.origin + '/docs/user-guide/features/plugin-catalog/', 302)
  if (path === '/install.ps1' || path === '/install.sh')
    return Response.redirect('https://raw.githubusercontent.com/CARCC-OCADE/OCADE-AGI/main/scripts' + path, 302)
  const accountPage = /^\/(?:auth|admin)(?:\/|$)/.test(path)
  const servicePath =
    /^\/(?:api|assets|fonts|icons|oauth|account|_serverFn|_server|_build|_actions|_functions|__server|agent|ocade-jarvis)(?:\/|$)/.test(
      path
    )
  if (!accountPage && !servicePath && !['/manifest.webmanifest'].includes(path)) return notFound()
  // The dashboard does not exist for anyone but staff and the owner: everyone else gets a plain 404.
  if (/^\/admin(?:\/|$)/.test(path) && !(await isStaff(request, env))) return notFound()
  // The staff cookie holds a session token: the account application has no use for it.
  const cookie = (request.headers.get('cookie') || '').split(/;\s*/).filter(c => c && !c.startsWith('ocade_staff=')).join('; ')
  const upstream = new Request(request)
  if (cookie) upstream.headers.set('cookie', cookie)
  else upstream.headers.delete('cookie')
  const response = await rebrand(path, await env.APP.fetch(upstream))
  if (!accountPage && response.headers.get('content-type')?.includes('text/html') && path !== '/ocade-jarvis')
    return notFound()
  // The preserved application renders its own auth shell and rehydrates its navigation.
  if (
    request.method === 'GET' &&
    (accountPage || path === '/ocade-jarvis') &&
    response.headers.get('content-type')?.includes('text/html')
  ) {
    return new HTMLRewriter()
      .on('main div.mt-6.text-muted-foreground', {
        element(el) {
          el.remove()
        }
      })
      .on('head', {
        element(el) {
          el.prepend('<script src="/investor-assets/navigation.js"></script>', { html: true })
          el.append('<link rel="stylesheet" href="/ocade-skin.css">', { html: true })
        }
      })
      .transform(response)
  }
  return response
}
