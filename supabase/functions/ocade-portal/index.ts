import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const url = Deno.env.get('SUPABASE_URL')!
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false }
})
const origin = 'https://ocade.in'
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store'
}
function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers })
}
function reject(status = 400): never {
  throw reply({ error: status }, status)
}
function check<T>(result: { data: T; error: unknown }): T {
  if (result.error) reject(502)
  return result.data
}
function field(v: unknown, max = 200, required = true) {
  if (typeof v !== 'string' || v.length > max || (required && !v.trim())) reject()
  return v.trim()
}
function address(v: unknown) {
  const s = field(v, 254).toLowerCase()
  if (!/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(s)) reject()
  return s
}
function uuid(v: unknown) {
  const id = field(v, 36)
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) reject()
  return id
}
async function list(table: string, order: string) {
  return check(await db.from(table).select('*').order(order, { ascending: false }).limit(500))
}
async function customers() {
  const people = []
  for (let page = 1; ; page++) {
    const { users } = check(await db.auth.admin.listUsers({ page, perPage: 200 }))
    if (!users.length) break
    const ids = users.map(u => u.id)
    const profiles = check(await db.from('profiles').select('id,display_name').in('id', ids))
    const usage = check(await db.from('portal_usage').select('*').in('user_id', ids))
    for (const u of users) {
      const row = usage.find(r => r.user_id === u.id)
      people.push({
        id: u.id,
        email: u.email,
        name: profiles.find(p => p.id === u.id)?.display_name,
        suspended: Date.parse(u.banned_until ?? '') > Date.now(),
        banned: row?.banned ?? false,
        quota: row?.quota ?? 50,
        used: row?.usage_day === new Date().toISOString().slice(0, 10) ? row.used : 0
      })
    }
    if (users.length < 200) break
  }
  return people
}

type Input = Record<string, unknown>
async function intake(action: string, b: Input, req: Request) {
  const email = address(b.email),
    message = field(b.message, 3000, action === 'contact')
  const ip = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
  if (!ip) reject(503)
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip))
  if (!check(await db.rpc('portal_rate', { bucket_id: Array.from(new Uint8Array(hash)).join('-') }))) reject(429)
  if (action === 'invest')
    check(
      await db.from('investor_leads').insert({
        email,
        message,
        name: field(b.name),
        firm: field(b.firm, 200, false),
        cheque_size: field(b.cheque_size, 80, false)
      })
    )
  else check(await db.from('portal_mail').insert({ email, message, status: 'received' }))
  return reply({ ok: true })
}
async function identity(req: Request) {
  const authorization = req.headers.get('authorization') ?? ''
  if (!authorization.startsWith('Bearer ')) reject(401)
  const jwt = authorization.slice(7)
  const {
    data: { user },
    error
  } = await db.auth.getUser(jwt)
  if (error || !user?.email_confirmed_at || user.app_metadata.provider !== 'google') reject(401)
  const claims = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
  if (!claims.amr?.some((m: { method: string }) => m.method === 'oauth')) reject(401)
  return { uid: user.id, authorization }
}
async function chat(uid: string, b: Input, authorization: string, req: Request) {
  if (b.consent !== true || !Array.isArray(b.messages) || !b.messages.length || b.messages.length > 24) reject()
  const messages = b.messages.map((m: { role: string; content: string }) => {
    if (!['user', 'assistant'].includes(m.role)) reject()
    return { role: m.role, content: field(m.content, 12000) }
  })
  const id = crypto.randomUUID()
  const reserved = await db.rpc('portal_reserve', { uid, request_id: id })
  if (reserved.error?.code === 'P0001') reject(429)
  const permitId = check(reserved)
  if (!permitId) reject(429)
  const ids = { generationId: id, idempotencyKey: id, surface: 'chat' }
  const result = await fetch(url + '/functions/v1/ocade-intelligence', {
    method: 'POST',
    headers: { authorization, origin, 'content-type': 'application/json', apikey: Deno.env.get('SUPABASE_ANON_KEY')! },
    body: JSON.stringify({
      ...ids,
      permit: { ...ids, id: permitId, source: 'server' },
      messages,
      privacy: { onlineInferenceConsented: true, sealed: false },
      tools: [],
      attachments: []
    }),
    signal: req.signal
  })
  if (!result.ok) reject(result.status)
  return new Response(result.body, { headers: { ...headers, 'Content-Type': 'text/event-stream' } })
}
async function dashboard() {
  const [people, admins, invites, leads, mail, history, settings] = await Promise.all([
    customers(),
    list('admins', 'role'),
    list('portal_invites', 'expires_at'),
    list('investor_leads', 'created_at'),
    list('portal_mail', 'created_at'),
    list('portal_audit', 'id'),
    list('portal_settings', 'id')
  ])
  return reply({
    people,
    admins,
    invites,
    leads,
    mail,
    history,
    settings: settings[0],
    health: {
      database: 'Connected',
      auth: 'Connected',
      edge: 'Connected',
      email: !!(Deno.env.get('RESEND_API_KEY') && Deno.env.get('PORTAL_FROM'))
    }
  })
}
async function sendMail(target: string, b: Input) {
  const key = Deno.env.get('RESEND_API_KEY'),
    from = Deno.env.get('PORTAL_FROM')
  if (!key || !from) reject(503)
  const message = field(b.message, 5000)
  const row = check(
    await db.from('portal_mail').insert({ email: target, message, status: 'pending' }).select('id').single()
  )
  const result = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': row.id },
    body: JSON.stringify({ from, to: [target], subject: 'OCADE correspondence', text: message })
  })
  check(
    await db
      .from('portal_mail')
      .update({ status: result.ok ? 'sent' : 'failed' })
      .eq('id', row.id)
  )
  if (!result.ok) reject(502)
}
async function editCustomer(target: string, action: string, b: Input) {
  if (check(await db.from('admins').select('role').eq('user_id', target).maybeSingle())) reject(403)
  if (action === 'delete') {
    if (b.confirm !== target) reject()
    check(await db.auth.admin.deleteUser(target))
  } else if (action === 'quota') {
    if (!Number.isInteger(b.quota)) reject()
    check(await db.from('portal_usage').upsert({ user_id: target, quota: b.quota }))
  } else {
    if (typeof b.enabled !== 'boolean') reject()
    if (action === 'suspend')
      check(await db.auth.admin.updateUserById(target, { ban_duration: b.enabled ? '876000h' : 'none' }))
    check(await db.from('portal_usage').upsert({ user_id: target, banned: b.enabled }))
  }
}
async function manage(uid: string, role: string, action: string, b: Input) {
  const owner = role === 'owner'
  if (role === 'readonly' || (!owner && !['lead', 'send', 'quota', 'ban', 'suspend'].includes(action))) reject(403)
  async function audit(event: string, target: string) {
    check(await db.from('portal_audit').insert({ actor: uid, action: event, target }))
  }
  const target = ['invite', 'withdraw', 'send'].includes(action)
    ? address(b.email)
    : action === 'settingsUpdate'
      ? 'site'
      : uuid(b.id)
  await audit(action + ' requested', target)
  switch (action) {
    case 'invite':
    case 'role':
      if (!['staff', 'readonly'].includes(field(b.role))) reject()
      if (action === 'invite') check(await db.from('portal_invites').insert({ email: target, role: b.role }))
      else
        check(
          await db.from('admins').update({ role: b.role }).eq('user_id', target).neq('role', 'owner').select().single()
        )
      break
    case 'withdraw':
      check(await db.from('portal_invites').delete().eq('email', target).select().single())
      break
    case 'revoke':
      check(await db.from('admins').delete().eq('user_id', target).neq('role', 'owner').select().single())
      break
    case 'lead':
      check(
        await db
          .from('investor_leads')
          .update({ stage: field(b.stage, 20), notes: field(b.notes, 5000, false) })
          .eq('id', target)
          .select('id')
          .single()
      )
      break
    case 'settingsUpdate':
      if (typeof b.chat_enabled !== 'boolean') reject()
      check(
        await db
          .from('portal_settings')
          .update({ chat_enabled: b.chat_enabled, announcement: field(b.announcement, 500, false) })
          .eq('id', 1)
      )
      break
    case 'send': {
      await sendMail(target, b)
      break
    }
    case 'delete':
    case 'suspend':
    case 'ban':
    case 'quota':
      await editCustomer(target, action, b)
      break
    default:
      reject()
  }
  await audit(action + (action === 'role' || action === 'invite' ? ' ' + b.role : '') + ' completed', target)
  return reply({ ok: true })
}
async function handle(req: Request) {
  if (req.headers.get('origin') !== origin) reject(403)
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST' || !req.headers.get('content-type')?.startsWith('application/json')) reject(405)
  const raw = await req.text()
  if (raw.length > 64000) reject(413)
  const b = JSON.parse(raw),
    action = field(b.action, 40)
  if (action === 'settings') return reply(check(await db.from('portal_settings').select().single()))
  if (action === 'invest' || action === 'contact') return intake(action, b, req)
  const { uid, authorization } = await identity(req)
  if (action === 'chat') return chat(uid, b, authorization, req)
  check(await db.rpc('portal_claim_invite', { uid }))
  const member = check(await db.from('admins').select('role').eq('user_id', uid).maybeSingle())
  if (!member) reject(403)
  if (action === 'dashboard') return dashboard()
  return manage(uid, member.role, action, b)
}
Deno.serve(async req => {
  try {
    return await handle(req)
  } catch (e) {
    return e instanceof Response ? e : reply({ error: 'Request failed' }, 500)
  }
})
