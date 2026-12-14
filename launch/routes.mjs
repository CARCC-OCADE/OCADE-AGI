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
function serveApp(request, env, path) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
  const key = env.SUPABASE_PUBLISHABLE_KEY ?? ''
  if (path === '/app' && !/^sb_publishable_[\w-]+$/.test(key))
    return new Response('Site configuration required', { status: 503 })
  const [type, body] = {
    '/app': ['text/html; charset=utf-8', () => appHtml(key)],
    '/app.js': ['text/javascript; charset=utf-8', () => appJs],
    '/app.css': ['text/css; charset=utf-8', () => appCss],
    '/ocade-skin.css': ['text/css; charset=utf-8', () => skinCss]
  }[path]
  return new Response(request.method === 'HEAD' ? null : body(), {
    headers: {
      'Content-Type': type,
      'Cache-Control': path === '/app' ? 'no-store' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src https://sazhgaisyhkdbrooycdv.supabase.co wss://sazhgaisyhkdbrooycdv.supabase.co; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
    }
  })
}
async function routeSite(request, env, url) {
  const path = url.pathname
  if (url.hostname === 'www.ocade.in') {
    url.hostname = 'ocade.in'
    return Response.redirect(url.href, 308)
  }
  if (/^\/(terms|investor-leads|api\/investor-interest)(\/|$)/i.test(path))
    return new Response(null, { status: 404 })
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
  if (['/app', '/app.js', '/app.css', '/ocade-skin.css'].includes(path)) return serveApp(request, env, path)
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
    return new Response(
      "self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));self.addEventListener('activate',e=>e.waitUntil(self.registration.unregister()));",
      { headers: { 'content-type': 'text/javascript', 'cache-control': 'no-store' } }
    )
  if (env.DOCS && (path === '/docs' || path.startsWith('/docs/'))) return docs(request, env, url)
  if (!env.APP) return
  if (path === '/') {
    if (['code', 'error', 'token_hash', 'access_token'].some(k => url.searchParams.has(k)))
      return Response.redirect(url.origin + '/auth/callback' + url.search, 302)
    return
  }
  if (
    path === '/privacy' ||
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
  if (path === '/robots.txt')
    return new Response(
      'User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /auth\nSitemap: https://ocade.in/docs/sitemap.xml\n'
    )
  if (path === '/sitemap.xml') return Response.redirect(url.origin + '/docs/sitemap.xml', 302)
  const accountPage = /^\/(?:auth|admin)(?:\/|$)/.test(path)
  const servicePath =
    /^\/(?:api|assets|fonts|icons|oauth|account|_serverFn|_server|_build|_actions|_functions|__server|agent|ocade-jarvis)(?:\/|$)/.test(
      path
    )
  if (!accountPage && !servicePath && !['/manifest.webmanifest'].includes(path))
    return new Response(null, { status: 404 })
  const response = await env.APP.fetch(request)
  if (!accountPage && response.headers.get('content-type')?.includes('text/html') && path !== '/ocade-jarvis')
    return new Response(null, { status: 404 })
  // The preserved application renders its own auth shell and rehydrates its navigation.
  if (
    request.method === 'GET' &&
    (accountPage || path === '/ocade-jarvis') &&
    response.headers.get('content-type')?.includes('text/html')
  ) {
    return new HTMLRewriter()
      .on('a[href="/terms"]', {
        element(el) {
          el.remove()
        }
      })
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
