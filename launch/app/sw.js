// ocade.in service worker: keeps the web app openable with no internet (airplane mode).
// The app shell is cached per site release; the inference engine per engine version; the model
// itself lives in OPFS and is never touched here, so site updates never download it again.
/* global VERSION */
const SHELL = 'ocade-shell-' + VERSION
const ENGINE = 'ocade-engine-4.0.0'
const SHELL_FILES = ['/app', '/app.js', '/app-engine.js', '/app.css', '/offline/dl.js', '/favicon.svg', '/manifest.webmanifest']
// Larger parts, kept once the person has opened the page that needs them, and then in every new release too.
const LATER_FILES = ['/app-code.js', '/app-pdf.js']

self.addEventListener('install', event => {
  // The new release is fully cached before it may take over, so a deployment never breaks offline use.
  event.waitUntil(
    Promise.all([caches.open(SHELL), ...LATER_FILES.map(url => caches.match(url).then(hit => hit && url))])
      .then(([cache, ...used]) => cache.addAll([...SHELL_FILES, ...used.filter(Boolean)].map(url => new Request(url, { cache: 'reload' }))))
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

/** Takes a copy made at once: by the time the cache is open, the page has read the answer itself. */
const keep = (path, copy) => caches.open(SHELL).then(c => c.put(path, copy)).catch(() => {})
const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))])

/** "Share to OCADE" from another app: kept on the device until the app opens and puts it in the message box. */
async function keepShare(request) {
  const form = await request.formData()
  const cache = await caches.open('share-inbox')
  for (const key of await cache.keys()) await cache.delete(key)
  const text = [form.get('title'), form.get('text'), form.get('url')].filter(Boolean).join('\n').slice(0, 20000)
  const shared = form.getAll('files').filter(f => typeof f !== 'string').slice(0, 8)
  await cache.put('/share-inbox/text', new Response(JSON.stringify({ text, files: shared.map(f => ({ name: f.name, type: f.type })) })))
  await Promise.all(shared.map((f, i) => cache.put('/share-inbox/' + i, new Response(f))))
  return Response.redirect('/app#/shared', 303)
}

self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method === 'POST' && url.origin === location.origin && url.pathname === '/share-target')
    return event.respondWith(keepShare(request).catch(() => Response.redirect('/app#/online', 303)))
  if (request.method !== 'GET' || url.origin !== location.origin) return
  // The app and the landing page open offline: try the network briefly, then the cached app.
  if (request.mode === 'navigate' && ['/', '/app', '/login', '/auth', '/chat'].includes(url.pathname)) {
    event.respondWith(
      withTimeout(fetch(request), 4000)
        .then(response => {
          if (url.pathname === '/app' && response.ok) keep('/app', response.clone())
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
  if (SHELL_FILES.includes(url.pathname) || LATER_FILES.includes(url.pathname)) {
    // Network first so the page and its script always come from the same release; the cache when offline.
    event.respondWith(
      withTimeout(fetch(request), 4000)
        .then(response => {
          if (response.ok) keep(url.pathname, response.clone())
          return response
        })
        .catch(async () => (await caches.match(url.pathname)) || Response.error())
    )
  }
})

// ---------- notifications: done, needs you, failed ----------
self.addEventListener('push', event => {
  let note = {}
  try { note = event.data.json() } catch { return }
  const needs = note.kind === 'needs_you'
  event.waitUntil(self.registration.showNotification(note.title || 'OCADE', {
    body: String(note.body || '').slice(0, 200), icon: '/investor-assets/icon-192.png', badge: '/investor-assets/icon-192.png',
    tag: note.task || 'ocade', renotify: needs, requireInteraction: needs, data: note,
    // Systems that cannot show buttons ignore them; tapping the notification opens the task instead.
    actions: needs && note.decide ? [{ action: 'allow', title: 'Allow' }, { action: 'deny', title: 'Deny' }] : []
  }))
})
self.addEventListener('notificationclick', event => {
  const note = event.notification.data || {}
  event.notification.close()
  event.waitUntil((async () => {
    if (event.action && note.decide) {
      const ok = await fetch(note.decide, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ticket: note.ticket, allow: event.action === 'allow' }) })
        .then(r => r.ok, () => false)
      if (ok) return
    }
    const target = '/app#/task/' + encodeURIComponent(note.task || '')
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(w => new URL(w.url).pathname === '/app')
    if (open) return open.focus().then(w => w.postMessage({ open: target }))
    return self.clients.openWindow(target)
  })())
})
