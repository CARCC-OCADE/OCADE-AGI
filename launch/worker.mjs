const login = '<button class="primary" data-login>Sign in with Google</button>'
const pages = new Map([
  [
    '/privacy',
    `<h1>Privacy</h1><p>CARCC uses Google account details through Supabase to sign you in and manage access. Your browser stores your session until sign-out. We record usage counters and administrative actions to manage capacity and prevent abuse.</p>
<p>When you use online chat, your recent messages, and the memory and custom instructions you turned on, are processed by Supabase and Google Gemini to produce an answer. Avoid sending sensitive information. Chat history, memory and attached files stay in your browser, under your account, until you delete them. Offline chat runs on your device and sends nothing. OCADE Control tasks are stored with your account so your devices can run them.</p>
<p>We store contact details, messages and investor enquiries in Supabase for follow-up. Authorised staff may access them. Outgoing replies use Resend. Cloudflare serves this site. These providers may process data outside your country.</p>
<p>We retain records for operational and legal needs. To request access, correction or deletion, <a href="/contact">contact CARCC</a>.</p>`
  ],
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
    if (path === '/') {
      headers['Content-Security-Policy'] =
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
      return serve(story, 'text/html')
    }
    const asset = ['/favicon.svg', '/favicon.png', '/apple-touch-icon.png', '/favicon.ico'].includes(path)
      ? '/investor-assets' + (path === '/favicon.ico' ? '/favicon.png' : path)
      : path
    if (asset.startsWith('/investor-assets/')) {
      if (!Object.hasOwn(assets, asset)) return serve('Not found', 'text/plain', 404)
      const [type, data] = assets[asset]
      const bytes = request.method === 'HEAD' ? null : Uint8Array.from(atob(data), c => c.charCodeAt(0))
      return new Response(bytes, {
        headers: { ...headers, 'Content-Type': type, 'Cache-Control': 'public, max-age=0, must-revalidate' }
      })
    }
    if (path === '/portal.css') return serve(css, 'text/css')
    if (path === '/portal.js') return serve(client, 'text/javascript')
    if (!pages.has(path)) return serve('Not found', 'text/plain', 404)
    const key = env.SUPABASE_PUBLISHABLE_KEY
    if (path !== '/privacy' && !/^sb_publishable_[\w-]+$/.test(key ?? ''))
      return serve('Site configuration required', 'text/plain', 503)
    return serve(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OCADE</title><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/portal.css">${path === '/privacy' ? '' : '<script type="module" src="/portal.js"></script>'}</head>
<body data-key="${path === '/privacy' ? '' : key}"><header><a class="brand" href="/">OCADE</a><nav><a href="/app">Chat</a><a href="/docs/">Docs</a><a href="/contact">Contact</a>${path === '/privacy' ? '<a href="/auth">Sign in</a>' : '<button id="account" data-login>Sign in</button>'}</nav></header>
<main><aside id="announcement"></aside><div id="notice" role="status"></div>${pages.get(path) ?? '<h1>Page not found</h1><a href="/">Return home</a>'}</main>
<footer><span>CARCC</span><a href="/privacy">Privacy</a><a href="/contact">Contact</a></footer>
</body></html>`,
      'text/html',
      pages.has(path) ? 200 : 404
    )
}
