// The landing page's two server features: the waitlist and cookieless visit counts. Both call
// SECURITY DEFINER functions in Supabase (migration 20261220090000) with the publishable key; the
// tables themselves stay closed by row-level security. The build inlines this file into the Worker.

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } })

async function rpc(supabase, env, name, args) {
  return fetch(`${supabase}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json' },
    body: JSON.stringify(args)
  })
}

// One network, one hash: the address the Worker sees, salted with the day, so rows cannot be traced back to it.
async function networkHash(request) {
  const ip = request.headers.get('cf-connecting-ip') || 'local'
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(new Date().toISOString().slice(0, 10) + '|' + ip))
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export async function waitlist(request, env, url, supabase) {
  const configured = /^sb_publishable_[\w-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY ?? '')
  if (request.method === 'GET') {
    if (!configured) return json({ count: null })
    const r = await rpc(supabase, env, 'ocade_waitlist_count', {})
    const count = r.ok ? await r.json() : null
    return json({ count: Number.isInteger(count) && count > 500 ? count : null }, 200, { 'cache-control': 'public, max-age=300' })
  }
  if (request.method !== 'POST') return json({ error: 'method' }, 405)
  if (!configured) return json({ error: 'unavailable' }, 503)
  // Only this site's own page may post, as JSON.
  if (request.headers.get('origin') !== url.origin || !(request.headers.get('content-type') || '').startsWith('application/json'))
    return json({ error: 'forbidden' }, 403)
  let body
  try {
    body = JSON.parse((await request.text()).slice(0, 2000))
  } catch {
    return json({ error: 'invalid' }, 400)
  }
  // Spam: bots fill the hidden field or post faster than a person can type. They are told it worked.
  if (body.website || !(Number(body.elapsed) >= 1500)) return json({ status: 'ok' })
  const email = String(body.email ?? '').trim()
  if (email.length > 254 || !/^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/.test(email)) return json({ error: 'invalid' }, 400)
  const r = await rpc(supabase, env, 'ocade_join_waitlist', {
    p_email: email,
    p_source: String(body.source ?? '').slice(0, 80),
    p_network: await networkHash(request)
  })
  if (!r.ok) return json({ error: 'unavailable' }, 502)
  const status = await r.json()
  if (status === 'invalid') return json({ error: 'invalid' }, 400)
  if (status === 'limited') return json({ error: 'limited' }, 429)
  return json({ status: 'ok' })
}

const BOTS = /bot|crawl|spider|slurp|preview|lighthouse|headless|monitor|curl|wget|python|node-fetch/i
// A page view: the page, the referring site's host (not the full address), UTM tags and the country.
// No cookie, no IP address, no user agent is stored.
export async function visit(request, env, url, supabase) {
  if (request.method !== 'GET' || !/^sb_publishable_[\w-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY ?? '')) return
  if (BOTS.test(request.headers.get('user-agent') || '') || request.headers.get('purpose') === 'prefetch') return
  let referrer = null
  try {
    const host = new URL(request.headers.get('referer') || '').hostname
    if (host && host !== url.hostname) referrer = host.replace(/^www\./, '')
  } catch {}
  const p = url.searchParams
  return rpc(supabase, env, 'ocade_record_visit', {
    p_path: url.pathname,
    p_referrer: referrer,
    p_source: p.get('utm_source'),
    p_medium: p.get('utm_medium'),
    p_campaign: p.get('utm_campaign'),
    p_country: request.cf?.country ?? null
  }).catch(() => {})
}
