const sitemap = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
  ['/', '/terms', '/privacy', '/cookies', '/acceptable-use', '/disclaimer', '/what-leaves'].map(p => `<url><loc>https://ocade.in${p}</loc></url>`).join('') + '</urlset>'
const login = '<button class="primary" data-login>Sign in with Google</button>'
const pages = new Map([
  [
    '/contact',
    '<h1>Contact CARCC</h1><form data-form="contact"><label>Email<input type="email" name="email" required maxlength="254"></label><label>Message<textarea name="message" required maxlength="3000"></textarea></label><button class="primary">Send message</button></form>'
  ],
  ['/auth/callback', '<h1>Completing sign-in</h1><p>Return to this browser to finish signing in.</p>'],
  ['/login', '<h1>Sign in</h1>' + login],
  ['/admin', '<h1>Administration</h1><div id="admin"></div>']
])
// Every answer: browsers keep to HTTPS, and pages that set no framing rule of their own (the docs) cannot be framed.
function harden(response) {
  if (response.status === 101) return response
  const hardened = new Response(response.body, response)
  hardened.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  // What the Permissions page offers, for this site only; everything else is off, also for anything embedded.
  hardened.headers.set('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), usb=(self), clipboard-write=(self), payment=(), serial=(), hid=(), bluetooth=(), midi=(), browsing-topics=()')
  hardened.headers.set('X-Content-Type-Options', 'nosniff')
  if (!hardened.headers.has('Referrer-Policy')) hardened.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  if (!(hardened.headers.get('Content-Security-Policy') || '').includes('frame-ancestors')) hardened.headers.set('X-Frame-Options', 'DENY')
  return hardened
}
export default {
  async fetch(request, env, ctx) {
    return harden(await handle(request, env, ctx))
  }
}
async function handle(request, env, ctx) {
    const url = new URL(request.url)
    const path = url.pathname
    const routed = await routeSite(request, env, url, ctx)
    if (routed) return routed
    const headers = {
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src data:; connect-src https://sazhgaisyhkdbrooycdv.supabase.co; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
    }
    function serve(body, type, status = 200) {
      return new Response(request.method === 'HEAD' ? null : body, {
        status,
        headers: { ...headers, 'Content-Type': type + '; charset=utf-8' }
      })
    }
    if (!['GET', 'HEAD'].includes(request.method)) return serve('Method not allowed', 'text/plain', 405)
    if (Object.hasOwn(legalPages, path)) {
      headers['Content-Security-Policy'] =
        "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
      headers['Cache-Control'] = 'public, max-age=300'
      ctx?.waitUntil?.(visit(request, env, url, SUPABASE))
      return serve(legalPages[path], 'text/html')
    }
    if (path === '/robots.txt') return serve('User-agent: *\nAllow: /\nDisallow: /auth\nDisallow: /app\nSitemap: https://ocade.in/sitemap.xml\n', 'text/plain')
    if (path === '/sitemap.xml') {
      headers['Cache-Control'] = 'public, max-age=3600'
      return serve(sitemap, 'application/xml')
    }
    if (path === '/site.webmanifest') return serve(assets['/investor-assets/site.webmanifest'] && atob(assets['/investor-assets/site.webmanifest'][1]), 'application/manifest+json')
    if (path === '/') {
      headers['Cache-Control'] = 'public, max-age=0, must-revalidate'
      headers['Content-Security-Policy'] =
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; manifest-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
      ctx?.waitUntil?.(visit(request, env, url, SUPABASE))
      return serve(story, 'text/html')
    }
    const asset = ['/favicon.svg', '/favicon.png', '/apple-touch-icon.png', '/favicon.ico'].includes(path) ? '/investor-assets' + path : path
    if (asset.startsWith('/investor-assets/')) {
      if (!Object.hasOwn(assets, asset)) return serve('Not found', 'text/plain', 404)
      const [type, data, hash] = assets[asset]
      const bytes = request.method === 'HEAD' ? null : Uint8Array.from(atob(data), c => c.charCodeAt(0))
      return new Response(bytes, {
        headers: { ...headers, 'Content-Type': type,
          'Cache-Control': url.searchParams.get('v') === hash ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate' }
      })
    }
    if (path === '/portal.css') return serve(css, 'text/css')
    if (path === '/portal.js') return serve(client, 'text/javascript')
    if (!pages.has(path)) return serve('Not found', 'text/plain', 404)
    const key = env.SUPABASE_PUBLISHABLE_KEY
    if (!/^sb_publishable_[\w-]+$/.test(key ?? ''))
      return serve('Site configuration required', 'text/plain', 503)
    return serve(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OCADE</title><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/portal.css"><script type="module" src="/portal.js"></script></head>
<body data-key="${key}"><header><a class="brand" href="/">OCADE</a><nav><a href="/app">Chat</a><a href="/docs/">Docs</a><a href="/contact">Contact</a><button id="account" data-login>Sign in</button></nav></header>
<main><aside id="announcement"></aside><div id="notice" role="status"></div>${pages.get(path) ?? '<h1>Page not found</h1><a href="/">Return home</a>'}</main>
<footer><span>© CARCC Private Limited</span><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/cookies">Cookies</a><a href="/acceptable-use">Acceptable use</a><a href="/disclaimer">Disclaimer</a></footer>
</body></html>`,
      'text/html',
      pages.has(path) ? 200 : 404
    )
}
