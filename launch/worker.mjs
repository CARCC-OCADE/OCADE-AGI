const login = '<button class="primary" data-login>Sign in with Google</button>'
const deck = '<button data-invest>Request investor access</button>'
const pages = new Map([
  [
    '/',
    `<section class="hero"><div class="eyebrow">CARCC &nbsp; / &nbsp; OCADE</div>
<h1>One agent for chat,<br>code and <em>desktop work.</em></h1>
<p>OCADE connects a conversation to a local gateway that can work with files, run commands and operate desktop applications with your permission.</p>
<div class="actions">${login}${deck}</div></section>
<section id="research"><h2>Research objectives</h2><div class="grid">
<article><b>AGI</b><h3>Artificial General Intelligence</h3><p>Human-like learning and reasoning.</p></article>
<article><b>ASI</b><h3>Artificial Superintelligence</h3><p>Superhuman expertise across fields.</p></article>
<article><b>AGSI</b><h3>Artificial General Superintelligence</h3><p>Autonomous discovery and invention.</p></article>
</div><p>AGI / ASI / AGSI are not achieved.</p></section>
<section><h2>What works today</h2><p>The launch checks for website chat, the CLI, the desktop Companion and computer control are pending. We will list verified capabilities here as each check passes.</p><a href="/docs/">Read the documentation →</a></section>
<section><h2>Roadmap</h2><ol><li>Verify Google sign-in and quota enforcement for web chat.</li><li>Test desktop actions through the gateway on macOS and Windows.</li><li>Publish signed installers and document the permissions each platform requires.</li></ol></section>
<section><h2>Security and privacy</h2><p>Web chat sends the conversation to Gemini after you consent. Provider credentials stay on the server. Desktop actions require separate device permissions.</p><a href="/privacy">Read our privacy policy →</a></section>
<section><h2>Team</h2><p>CARCC develops OCADE. For engineering questions, partnerships and research enquiries, <a href="/contact">contact the team</a>.</p></section>
<section><h2>FAQ</h2><details><summary>Does the website control my computer?</summary><p>No. Desktop actions run through the local app and gateway.</p></details>
<details><summary>What is the Companion?</summary><p>The Companion is the OCADE desktop app for Windows and macOS.</p></details>
<details><summary>How do I request the investor deck?</summary><p>Send your details for the team to review.</p>${deck}</details></section>`
  ],
  [
    '/privacy',
    `<h1>Privacy</h1><p>CARCC uses Google account details through Supabase to sign you in and manage access. Your browser stores your session until sign-out. We record usage counters and administrative actions to manage capacity and prevent abuse.</p>
<p>When you consent to online chat, recent messages are processed by Supabase and Google Gemini. Avoid sending sensitive information. The chat page keeps the transcript in memory until you leave or reload.</p>
<p>We store contact details, messages and investor enquiries in Supabase for follow-up. Authorised staff may access them. Outgoing replies use Resend. Cloudflare serves this site. These providers may process data outside your country.</p>
<p>We retain records for operational and legal needs. To request access, correction or deletion, <a href="/contact">contact CARCC</a>.</p>`
  ],
  [
    '/terms',
    `<h1>Terms</h1><p>Use OCADE only on systems and data you are authorised to access. Keep your account secure. Do not evade limits, interfere with other users or use the service for unlawful activity.</p>
<p>Review generated answers and actions before relying on them. Features and usage limits may change. CARCC may suspend access to protect users or investigate abuse.</p>
<p>Research objectives are forward-looking. AGI / ASI / AGSI are not achieved. Investor material is for information and does not constitute an offer of securities.</p><a href="/contact">Contact CARCC</a>`
  ],
  [
    '/contact',
    '<h1>Contact CARCC</h1><form data-form="contact"><label>Email<input type="email" name="email" required maxlength="254"></label><label>Message<textarea name="message" required maxlength="3000"></textarea></label><button class="primary">Send message</button></form>'
  ],
  ['/auth/callback', '<h1>Completing sign-in</h1><p>Return to this browser to finish signing in.</p>'],
  ['/login', '<h1>Sign in</h1>' + login],
  ['/chat', '<h1>Chat</h1><div id="chat"></div>'],
  ['/admin', '<h1>Administration</h1><div id="admin"></div>']
])
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    const headers = {
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self'; font-src data:; connect-src https://sazhgaisyhkdbrooycdv.supabase.co; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
    }
    function serve(body, type, status = 200) {
      return new Response(request.method === 'HEAD' ? null : body, {
        status,
        headers: { ...headers, 'Content-Type': type + '; charset=utf-8' }
      })
    }
    if (!['GET', 'HEAD'].includes(request.method)) return serve('Method not allowed', 'text/plain', 405)
    if (path === '/portal.css') return serve(css, 'text/css')
    if (path === '/portal.js') return serve(client, 'text/javascript')
    const key = env.SUPABASE_PUBLISHABLE_KEY
    if (!/^sb_publishable_[\w-]+$/.test(key ?? '')) return serve('Site configuration required', 'text/plain', 503)
    return serve(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OCADE · CARCC</title><link rel="stylesheet" href="/portal.css"><script type="module" src="/portal.js"></script></head>
<body data-key="${key}"><header><a class="brand" href="/">OCADE</a><nav><a href="/chat">Chat</a><a href="/docs/">Docs</a><a href="/contact">Contact</a><button id="account" data-login>Sign in</button></nav></header>
<main><aside id="announcement"></aside><div id="notice" role="status"></div>${pages.get(path) ?? '<h1>Page not found</h1><a href="/">Return home</a>'}</main>
<footer><span>CARCC</span><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/contact">Contact</a></footer>
<div class="bar"><button data-invest>Investing? Request the deck</button></div>
<dialog><button class="close" aria-label="Close">Close</button><h2>Request the deck</h2>
<form data-form="invest"><label>Name<input name="name" required maxlength="200"></label><label>Email<input type="email" name="email" required maxlength="254"></label>
<label>Firm<input name="firm" maxlength="200"></label><label>Cheque size and currency<input name="cheque_size" maxlength="80"></label>
<label>Message<textarea name="message" maxlength="3000"></textarea></label><p>CARCC will use these details to follow up. <a href="/privacy">Privacy</a></p><button class="primary">Submit request</button><output></output></form></dialog></body></html>`,
      'text/html',
      pages.has(path) ? 200 : 404
    )
  }
}
