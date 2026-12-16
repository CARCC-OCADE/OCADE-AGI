// ocade.in service worker: keeps the web app openable with no internet (airplane mode).
// The app shell is cached per site release; the inference engine per engine version; the model
// itself lives in OPFS and is never touched here, so site updates never download it again.
/* global VERSION */
const SHELL = 'ocade-shell-' + VERSION
const ENGINE = 'ocade-engine-4.0.0'
const SHELL_FILES = ['/app', '/app.js', '/app-engine.js', '/app.css', '/offline/dl.js', '/favicon.svg', '/manifest.webmanifest']

self.addEventListener('install', event => {
  // The new release is fully cached before it may take over, so a deployment never breaks offline use.
  event.waitUntil(
    caches
      .open(SHELL)
      .then(cache => cache.addAll(SHELL_FILES.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('ocade-') && k !== SHELL && k !== ENGINE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))])

self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return
  // The app and the landing page open offline: try the network briefly, then the cached app.
  if (request.mode === 'navigate' && ['/', '/app', '/login', '/auth', '/chat'].includes(url.pathname)) {
    event.respondWith(
      withTimeout(fetch(request), 4000)
        .then(response => {
          if (url.pathname === '/app' && response.ok) caches.open(SHELL).then(c => c.put('/app', response.clone()))
          return response
        })
        .catch(async () => (await caches.match('/app', { ignoreSearch: true })) || Response.error())
    )
    return
  }
  if (url.pathname.startsWith('/offline/engine/')) {
    event.respondWith(
      caches.open(ENGINE).then(async cache => {
        const hit = await cache.match(request)
        if (hit) return hit
        const response = await fetch(request)
        if (response.ok) cache.put(request, response.clone())
        return response
      })
    )
    return
  }
  if (SHELL_FILES.includes(url.pathname)) {
    // Network first so the page and its script always come from the same release; the cache when offline.
    event.respondWith(
      withTimeout(fetch(request), 4000)
        .then(response => {
          if (response.ok) caches.open(SHELL).then(c => c.put(url.pathname, response.clone()))
          return response
        })
        .catch(async () => (await caches.match(url.pathname)) || Response.error())
    )
  }
})
