// Cookieless visit counts. They call a SECURITY DEFINER function in Supabase (migration 20261220090000) with the publishable
// key; the table itself stays closed by row-level security. The build inlines this file into the Worker.

async function rpc(supabase, env, name, args) {
  return fetch(`${supabase}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json' },
    body: JSON.stringify(args)
  })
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
