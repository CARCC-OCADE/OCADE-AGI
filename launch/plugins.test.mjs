// Plugins from end to end: the real ocade-app function, bundled for Node, against an in-memory database and a fake
// service that enforces OAuth the way real ones do (discovery, registration, PKCE, one-use codes, rotating refresh).
import { fileURLToPath } from 'node:url'
import { test, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { PLUGINS, readPlugin } from './plugins.mjs'
import { readFileSync } from 'node:fs'
import worker from './dist/worker.mjs'
import example from './plugins/example/server.mjs'

const ALICE = 'user-alice', BOB = 'user-bob'
let handler, tables, service, model, fetched
const reset = () => {
  tables = { ocade_app_connectors: [], ocade_app_oauth_clients: [], ocade_app_oauth_flows: [], ocade_app_settings: [] }
  service = { codes: new Map(), access: new Set(), refresh: new Map(), clients: 0, revoked: [], ttl: 3600, made: [], n: 0 }
  model = () => ({ text: 'Hello' })
  fetched = []
}
beforeEach(reset)

// The slice of the Supabase client the function uses.
function from(name) {
  const rows = (tables[name] ||= [])
  const tests = []
  let op = 'select', value, conflict, one = false
  const q = {
    select: () => q, order: () => q, limit: () => q,
    insert: v => ((op = 'insert'), (value = v), q), update: v => ((op = 'update'), (value = v), q),
    upsert: (v, o) => ((op = 'upsert'), (value = v), (conflict = (o?.onConflict ?? 'issuer').split(',')), q), delete: () => ((op = 'delete'), q),
    eq: (k, v) => (tests.push(r => r[k] === v), q), gt: (k, v) => (tests.push(r => r[k] > v), q), lt: (k, v) => (tests.push(r => r[k] < v), q), is: (k, v) => (tests.push(r => (r[k] ?? null) === v), q),
    in: (k, v) => (tests.push(r => v.includes(r[k])), q), or: () => q, not: () => q,
    maybeSingle: () => ((one = true), q), single: () => ((one = true), q),
    then(resolve) {
      const hit = rows.filter(r => tests.every(t => t(r)))
      let out = hit.map(r => ({ ...r }))
      if (op === 'insert') rows.push({ ...value }), (out = [value])
      if (op === 'update') hit.forEach(r => Object.assign(r, value))
      if (op === 'delete') tables[name] = rows.filter(r => !hit.includes(r))
      if (op === 'upsert') {
        const old = rows.find(r => conflict.every(k => r[k] === value[k]))
        old ? Object.assign(old, value) : rows.push({ id: crypto.randomUUID(), status: 'ready', approval: 'ask', ...value })
      }
      resolve({ data: one ? (out[0] ?? null) : out, error: null, count: out.length })
    }
  }
  return q
}
globalThis.__db = {
  from,
  rpc: async name => ({ data: true, error: null, name }),
  auth: { getUser: async t => ({ data: { user: { alice: { id: ALICE }, bob: { id: BOB } }[t] ?? null } }), admin: { listUsers: async () => ({ data: { users: [] } }) } }
}

const AS = 'https://login.tasks.example', MCP = 'https://mcp.tasks.example/mcp'
const reply = (body, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const issue = () => {
  const access = 'at-' + ++service.n, refresh = 'rt-' + service.n
  service.access.add(access)
  service.refresh.set(refresh, access)
  return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: service.ttl }
}
async function fakeFetch(input, init = {}) {
  const url = String(input), path = new URL(url)
  fetched.push(url)
  if (path.hostname === 'generativelanguage.googleapis.com') {
    const answer = model(JSON.parse(init.body))
    return reply({ candidates: [{ content: { role: 'model', parts: answer.call ? [{ functionCall: answer.call }] : [{ text: answer.text }] } }] })
  }
  if (url === 'https://mcp.tasks.example/.well-known/oauth-protected-resource/mcp') return reply({ resource: MCP, authorization_servers: [AS], scopes_supported: ['tasks'] })
  if (url === AS + '/.well-known/oauth-authorization-server')
    return reply({ issuer: AS, authorization_endpoint: AS + '/authorize', token_endpoint: AS + '/token', registration_endpoint: AS + '/register', revocation_endpoint: AS + '/revoke',
      code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], authorization_response_iss_parameter_supported: true })
  if (url === AS + '/register') return service.clients++, reply({ client_id: 'client-1' }, 201)
  if (url === AS + '/revoke') return service.revoked.push(new URLSearchParams(init.body).get('token')), reply({})
  if (url === AS + '/token') {
    const f = Object.fromEntries(new URLSearchParams(init.body))
    if (f.client_id !== 'client-1' || f.resource !== MCP) return reply({ error: 'invalid_client' }, 401)
    if (f.grant_type === 'refresh_token') return service.refresh.delete(f.refresh_token) ? reply(issue()) : reply({ error: 'invalid_grant' }, 400)
    const expected = service.codes.get(f.code)
    service.codes.delete(f.code)
    if (!expected || createHash('sha256').update(f.code_verifier).digest('base64url') !== expected) return reply({ error: 'invalid_grant' }, 400)
    return reply(issue())
  }
  if (url === MCP) {
    const token = (init.headers.Authorization ?? '').replace('Bearer ', '')
    if (!service.access.has(token)) return reply({ error: 'unauthorized' }, 401, { 'www-authenticate': 'Bearer resource_metadata="https://mcp.tasks.example/.well-known/oauth-protected-resource/mcp"' })
    const m = JSON.parse(init.body)
    if (m.id === undefined) return new Response(null, { status: 202 })
    const result = m.method === 'tools/list' ? { tools: [{ name: 'find', annotations: { readOnlyHint: true } }, { name: 'create', title: 'Create task' }] }
      : m.method === 'tools/call' ? (service.made.push(m.params), { content: [{ type: 'text', text: 'done' }] }) : {}
    return reply({ jsonrpc: '2.0', id: m.id, result })
  }
  return reply({}, 404)
}

before(async () => {
  const env = { SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'service-key', GEMINI_API_KEY: 'AIzaTest' }
  globalThis.Deno = { env: { get: k => env[k], toObject: () => env }, serve: f => (handler = f) }
  const out = await build({
    entryPoints: [fileURLToPath(new URL('../supabase/functions/ocade-app/index.ts', import.meta.url))], bundle: true, write: false, format: 'esm', platform: 'neutral',
    plugins: [{ name: 'fakes', setup(b) {
      b.onResolve({ filter: /^(npm|jsr):/ }, a => ({ path: a.path, namespace: 'fake' }))
      b.onLoad({ filter: /supabase/, namespace: 'fake' }, () => ({ contents: 'export const createClient = () => globalThis.__db' }))
      b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ contents: 'export const createRemoteJWKSet = () => {}, jwtVerify = () => {}; export default {}' }))
    } }]
  })
  globalThis.fetch = fakeFetch
  console.log = () => {}
  await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
})
const call = async (route, body, who = 'alice') => {
  const r = await handler(new Request('https://fn.example/ocade-app/' + route, { method: 'POST', headers: { origin: 'https://ocade.in', authorization: 'Bearer ' + who }, body: JSON.stringify(body) }))
  return { status: r.status, ...(await r.json()) }
}
/** Plays the person signing in on the service's page. */
const signIn = url => {
  const q = new URL(url).searchParams, code = 'code-' + ++service.n
  service.codes.set(code, q.get('code_challenge'))
  return { code, state: q.get('state'), iss: AS }
}
const connect = async () => {
  const started = await call('plugin-connect', { name: 'Tasks', url: MCP, signIn: true, instructions: 'Keep titles short.' })
  return call('plugin-finish', signIn(started.authorize))
}

test('OAuth: discovery, registration, PKCE and a sealed sign-in', async () => {
  const { status, authorize } = await call('plugin-connect', { name: 'Tasks', url: MCP, signIn: true })
  assert.equal(status, 200)
  const q = new URL(authorize).searchParams
  assert.deepEqual([q.get('response_type'), q.get('client_id'), q.get('redirect_uri'), q.get('code_challenge_method'), q.get('resource'), q.get('scope')],
    ['code', 'client-1', 'https://ocade.in/plugins/callback', 'S256', MCP, 'tasks'])
  const back = signIn(authorize)
  // Another person cannot finish it, and it still works for the one who started it.
  assert.equal((await call('plugin-finish', back, 'bob')).error, 'sign_in_expired')
  assert.deepEqual(await call('plugin-finish', back), { status: 200, ok: true, name: 'Tasks', tools: 2 })
  assert.equal((await call('plugin-finish', back)).error, 'sign_in_expired')
  const [row] = tables.ocade_app_connectors
  assert.equal(row.user_id, ALICE)
  assert.equal(row.method, 'oauth')
  assert.equal(row.token, null)
  assert.doesNotMatch(JSON.stringify(tables), /at-\d|rt-\d/, 'no readable token is stored')
  // The registration is reused by the next person.
  await call('plugin-connect', { name: 'Tasks', url: MCP, signIn: true }, 'bob')
  assert.equal(service.clients, 1)
})
test('a reply from another issuer, or without one, is refused before the code is sent anywhere', async () => {
  for (const iss of ['https://evil.example', undefined]) {
    const { authorize } = await call('plugin-connect', { name: 'Tasks', url: MCP, signIn: true })
    fetched = []
    assert.equal((await call('plugin-finish', { ...signIn(authorize), iss })).error, 'sign_in_failed')
    assert.deepEqual(fetched, [])
  }
})
test('private addresses are refused', async () => {
  for (const url of ['http://a.example/mcp', 'https://localhost/mcp', 'https://10.0.0.1/mcp', 'https://[::1]/mcp', 'https://db.internal/mcp', 'https://intranet/mcp', 'https://u:p@a.example/mcp'])
    assert.equal((await call('plugin-connect', { name: 'X', url })).error, 'bad_connector', url)
})
test('chat reads freely, and asks before a plugin changes something', async () => {
  await connect()
  const messages = [{ role: 'user', text: 'Add a task' }]
  let turn = 0
  model = body => {
    const tool = name => body.tools[0].function_declarations.find(t => t.name.endsWith('_' + name)).name
    return [() => ({ call: { name: tool('find'), args: {} } }), () => ({ call: { name: tool('create'), args: { title: 'Milk' } } }), () => ({ text: 'Added.' })][turn++]()
  }
  const asked = await call('chat', { messages })
  assert.deepEqual(asked.approve, [{ server: 'Tasks', title: 'Create task', args: '{\n "title": "Milk"\n}' }])
  assert.deepEqual(service.made.map(m => m.name), ['find'])
  assert.doesNotMatch(asked.resume, /Milk/)
  // The permission belongs to this person and this message.
  assert.equal((await call('chat', { messages, resume: asked.resume, allow: true }, 'bob')).error, 'approval_expired')
  assert.equal((await call('chat', { messages: [{ role: 'user', text: 'Other' }], resume: asked.resume, allow: true })).error, 'approval_expired')
  const done = await call('chat', { messages, resume: asked.resume, allow: true })
  assert.equal(done.text, 'Added.')
  assert.deepEqual(service.made.at(-1), { name: 'create', arguments: { title: 'Milk' } })
  assert.deepEqual(done.activity, ['Tasks: find', 'Tasks: Create task'])
})
test('"Don\'t allow" runs nothing and tells the model', async () => {
  await connect()
  let told
  model = body => {
    const last = body.contents.at(-1).parts[0].functionResponse
    if (last) return (told = last.response.error), { text: 'Not done.' }
    return { call: { name: body.tools[0].function_declarations[1].name, args: {} } }
  }
  const messages = [{ role: 'user', text: 'Add a task' }]
  const { resume } = await call('chat', { messages })
  assert.equal((await call('chat', { messages, resume, allow: false })).text, 'Not done.')
  assert.match(told, /did not allow/)
  assert.deepEqual(service.made, [])
})
test('an expired sign-in is refreshed; a dead one asks to connect again and the chat still answers', async () => {
  service.ttl = 1
  await connect()
  service.ttl = 3600
  const messages = [{ role: 'user', text: 'Hi' }]
  let tools
  model = body => ((tools = body.tools), { text: 'Hello' })
  assert.equal((await call('chat', { messages })).text, 'Hello')
  assert.equal(tools[0].function_declarations.length, 2)
  assert.equal(tables.ocade_app_connectors[0].status, 'ready')
  service.access.clear()
  assert.equal((await call('chat', { messages })).text, 'Hello')
  assert.equal(tools, undefined)
  assert.equal(tables.ocade_app_connectors[0].status, 'reconnect')
})
test('removing a plugin revokes its sign-in, and only the owner can', async () => {
  await connect()
  const [{ id }] = tables.ocade_app_connectors
  await call('plugin-remove', { id }, 'bob')
  assert.equal(tables.ocade_app_connectors.length, 1)
  await call('plugin-remove', { id })
  assert.equal(tables.ocade_app_connectors.length, 0)
  assert.match(service.revoked[0], /^rt-/)
})

// ---------- OCADE's own MCP server, the example and the format ----------
const rpc = async (send, method, params, id = 1) => (await send(new Request('https://ocade.in/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) }))).json()
const toolkit = r => worker.fetch(r, {})
const use = async (name, args) => (await rpc(toolkit, 'tools/call', { name, arguments: args })).result
test('OCADE Toolkit speaks MCP and computes exactly', async () => {
  assert.equal((await rpc(toolkit, 'initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'ocade-toolkit')
  const { tools } = (await rpc(toolkit, 'tools/list')).result
  assert.deepEqual(tools.map(t => t.name), ['calculate', 'convert', 'world_time', 'date_math', 'make_id'])
  assert.ok(tools.every(t => t.annotations.readOnlyHint && t.inputSchema.type === 'object'))
  const sums = { '24999*18%': '4499.82', '-2^2': '-4', '2^3^2': '512', '(1+2)*3/4': '2.25', 'sqrt(2)^2': '2', '0.1+0.2': '0.3', '₹1,00,000 / 8': '12500', '2*-3': '-6' }
  for (const [expression, answer] of Object.entries(sums)) assert.equal((await use('calculate', { expression })).content[0].text, answer, expression)
  for (const expression of ['1/0', '2+', 'process.exit()', 'constructor(1)', '('.repeat(400)]) assert.equal((await use('calculate', { expression })).isError, true, expression)
  assert.equal((await use('convert', { value: 1, from: 'tola', to: 'g' })).content[0].text, '11.6638038 g')
  assert.equal((await use('convert', { value: 98.6, from: '°F', to: 'C' })).content[0].text, '37 C')
  assert.equal((await use('convert', { value: 1, from: 'kg', to: 'km' })).isError, true)
  assert.match((await use('date_math', { from: '2026-02-28', to: '2026-03-01' })).content[0].text, /^1 days/)
  assert.equal((await use('date_math', { from: '2026-02-30' })).isError, true)
  assert.match((await use('world_time', { zone: 'Asia/Kolkata' })).content[0].text, /GMT\+5:30/)
  assert.match((await use('make_id', { kind: 'token', length: 30 })).content[0].text, /^[A-Za-z2-9]{30}$/)
  assert.equal((await toolkit(new Request('https://ocade.in/mcp'))).status, 405)
  assert.equal((await toolkit(new Request('https://ocade.in/mcp', { method: 'POST', body: '{' }))).status, 400)
})
test('the example plugin works and marks which tools change things', async () => {
  const { tools } = (await rpc(example.fetch, 'tools/list')).result
  assert.deepEqual(tools.map(t => [t.name, t.annotations.readOnlyHint]), [['find_order', true], ['refund_order', false]])
  assert.match((await rpc(example.fetch, 'tools/call', { name: 'refund_order', arguments: { id: 1002 } })).result.content[0].text, /refunded: ₹2299/)
  const file = readFileSync(new URL('./plugins/example/ocade-plugin.json', import.meta.url), 'utf8')
  assert.equal(readPlugin(file).name, 'Shop orders')
})
test('plugin files are checked before they are shown', () => {
  const ok = { version: 1, name: 'A', server: { url: 'https://a.example/mcp' } }
  assert.equal(readPlugin(JSON.stringify(ok)).auth, 'oauth')
  for (const bad of ['x', '[]', '{}', JSON.stringify({ ...ok, version: 2 }), JSON.stringify({ ...ok, name: '' }), JSON.stringify({ ...ok, server: { url: 'http://a.example' } })]) assert.throws(() => readPlugin(bad), bad)
})
test('the directory has unique https plugins', () => {
  assert.equal(new Set(PLUGINS.map(p => p.id)).size, PLUGINS.length)
  assert.equal(new Set(PLUGINS.map(p => p.url)).size, PLUGINS.length)
  for (const p of PLUGINS) assert.ok(new URL(p.url).protocol === 'https:' && p.description && p.starter && ['oauth', 'none'].includes(p.auth), p.id)
})
test('the sign-in return keeps the code out of the query string', async () => {
  const r = await worker.fetch(new Request('https://ocade.in/plugins/callback?code=abc&state=xyz&extra=1'), {})
  assert.equal(r.status, 302)
  assert.equal(r.headers.get('location'), 'https://ocade.in/app#/apps/connected?code=abc&state=xyz')
  assert.equal(r.headers.get('referrer-policy'), 'no-referrer')
})
