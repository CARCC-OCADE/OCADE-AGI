// A small Supabase on this machine: real Postgres with the real migrations, real PostgREST, and the real Edge
// Function under Deno. Only sign-in, the AI provider and the push service are stand-ins. Used by server.test.mjs and by
// the web app's connect.spec.js, so one test can go from the browser through the server to a real Companion.
//   node supabase/tests/stack.mjs            runs it until Ctrl+C and prints how to reach it
import { execFileSync, spawn } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, chownSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..')
const { WebSocketServer } = createRequire(join(ROOT, 'launch', 'package.json'))('ws')
const PG = process.env.PG_BIN || '/usr/lib/postgresql/16/bin'
const SECRET = 'local-test-secret-that-is-long-enough-for-hs256'
const b64 = x => Buffer.from(x).toString('base64url')
export function jwt(claims) {
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })) + '.' + b64(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, ...claims }))
  return head + '.' + createHmac('sha256', SECRET).update(head).digest('base64url')
}
function verify(token) {
  const [h, p, s] = String(token).split('.')
  if (!s || createHmac('sha256', SECRET).update(h + '.' + p).digest('base64url') !== s) return null
  const claims = JSON.parse(Buffer.from(p, 'base64url'))
  return claims.exp > Date.now() / 1000 ? claims : null
}
const until = async (check, what, ms = 60000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 60))) if (await check().catch(() => false)) return
  throw new Error(what + ' did not start')
}
const text = async req => { const parts = []; for await (const c of req) parts.push(c); return Buffer.concat(parts) }

export async function start({ port = 54321, deno = process.env.DENO || 'deno', vapid = {} } = {}) {
  const [pgPort, restPort, fnPort] = [port + 1, port + 2, port + 3]
  const folder = mkdtempSync(join(tmpdir(), 'ocade-pg-'))
  const root = process.getuid?.() === 0
  const user = root ? Number(execFileSync('id', ['-u', 'postgres'])) : undefined
  if (root) chownSync(folder, user, user)
  const as = root ? { uid: user, gid: user } : {}
  execFileSync(join(PG, 'initdb'), ['-D', folder + '/db', '-U', 'postgres', '-A', 'trust', '--no-sync', '-E', 'UTF8', '--locale=C'], { stdio: 'ignore', ...as })
  const children = [spawn(join(PG, 'postgres'), ['-D', folder + '/db', '-p', String(pgPort), '-k', folder, '-c', 'fsync=off', '-c', 'listen_addresses=127.0.0.1'], { stdio: 'ignore', ...as })]
  const url = `postgres://postgres@127.0.0.1:${pgPort}/postgres`
  const psql = (sql, ...args) => execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-qAt', ...args], { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  await until(async () => psql('select 1') === '1', 'Postgres')
  psql(readFileSync(join(HERE, 'platform.sql'), 'utf8'))
  const migrations = join(HERE, '..', 'migrations')
  for (const file of readdirSync(migrations).sort().filter(f => /ocade_app/.test(f))) psql(readFileSync(join(migrations, file), 'utf8'), '-1')
  const name = 'ocade-postgrest-' + port
  children.push(spawn('docker', ['run', '--rm', '--name', name, '--network', 'host', '-e', `PGRST_DB_URI=postgres://authenticator:x@127.0.0.1:${pgPort}/postgres`, '-e', 'PGRST_DB_SCHEMAS=public',
    '-e', 'PGRST_DB_ANON_ROLE=anon', '-e', `PGRST_JWT_SECRET=${SECRET}`, '-e', `PGRST_SERVER_PORT=${restPort}`, 'postgrest/postgrest:v12.2.3'], { stdio: 'ignore' }))

  const base = `http://127.0.0.1:${port}`
  const state = { model: [], modelCalls: [], pushes: [], waking: 0, passwords: {}, refresh: {} }
  const anon = jwt({ role: 'anon' }), service = jwt({ role: 'service_role' })
  const session = token => {
    const claims = verify(token)
    return claims?.sub && psql(`select 1 from auth.sessions where id='${claims.session_id}'`) === '1' ? claims : null
  }
  const auth = async (req, path, body) => {
    const token = String(req.headers.authorization || '').replace('Bearer ', '')
    if (path === '/auth/v1/user') {
      const claims = session(token)
      return claims ? [200, { id: claims.sub, email: claims.email, aud: 'authenticated', role: 'authenticated' }] : [403, { code: 'session_not_found', msg: 'Session does not exist' }]
    }
    if (path === '/auth/v1/logout') {
      const claims = verify(token)
      if (claims) psql(`delete from auth.sessions where user_id='${claims.sub}'` + (req.url.includes('global') ? '' : ` and id='${claims.session_id}'`))
      return [204, null]
    }
    if (path === '/auth/v1/token') { // the web app's own sign-in form, for the people in state.passwords
      const { email, password, refresh_token: old } = JSON.parse(body || '{}')
      const who = old ? state.refresh[old] : state.passwords[email] && state.passwords[email] === password && email
      if (!who) return [400, { code: 'invalid_credentials', msg: 'Invalid login credentials' }]
      const p = person(who, req.headers['user-agent'] || 'Test browser'), refresh = randomUUID()
      state.refresh[refresh] = who
      return [200, { access_token: p.token, refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: p.id, email: who, aud: 'authenticated', role: 'authenticated' } }]
    }
    if (verify(token)?.role !== 'service_role') return [401, {}]
    if (path.startsWith('/auth/v1/admin/users/')) {
      const id = path.split('/').pop().replace(/[^\w-]/g, '')
      if (req.method === 'DELETE') psql(`delete from auth.users where id='${id}'`)
      return [200, { id }]
    }
    return [404, { path, body }]
  }
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, base).pathname
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }
    const send = (status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...cors, ...headers }); res.end(body === null ? undefined : JSON.stringify(body)) }
    try {
      if (req.method === 'OPTIONS') return send(204, null)
      const body = await text(req)
      if (path === '/model') {
        const request = JSON.parse(body)
        state.modelCalls.push(request)
        const next = state.model.length > 1 ? state.model.shift() : state.model[0]
        const parts = typeof next === 'function' ? await next(request) : next
        return send(200, { candidates: [{ content: { role: 'model', parts: parts || [{ text: 'ok' }] } }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 50 } })
      }
      if (path === '/push') { state.pushes.push({ to: new URL(req.url, base).searchParams.get('to'), headers: req.headers, body }); return send(state.pushStatus || 201, {}) }
      if (path.startsWith('/auth/v1/')) return send(...(await auth(req, path, body.toString())))
      const target = path.startsWith('/rest/v1') ? `http://127.0.0.1:${restPort}${req.url.slice(8)}` : `http://127.0.0.1:${fnPort}${req.url}`
      const headers = { ...req.headers }
      for (const h of ['host', 'connection', 'content-length', 'transfer-encoding', 'accept-encoding']) delete headers[h]
      // The function and PostgREST both see a signed-out browser when its session has ended.
      if (path.startsWith('/rest/v1') && !headers.authorization) headers.authorization = 'Bearer ' + anon
      headers['cf-connecting-ip'] ||= '10.0.0.1'
      const r = await fetch(target, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body, redirect: 'manual' })
      const out = Object.fromEntries([...r.headers].filter(([k]) => !/^(content-encoding|content-length|transfer-encoding|access-control|connection|vary)/.test(k)))
      res.writeHead(r.status, { ...out, ...cors })
      res.end(Buffer.from(await r.arrayBuffer()))
    } catch (error) { if (!res.headersSent) send(500, { error: String(error) }) }
  })
  // Realtime: the broadcast part of Supabase's channel protocol, fed by Postgres itself.
  const sockets = new WebSocketServer({ server, path: '/realtime/v1/websocket' })
  const joined = new Map()
  sockets.on('connection', ws => ws.on('message', data => {
    const m = JSON.parse(data)
    if (m.event === 'phx_join') joined.set(ws, (joined.get(ws) || new Set()).add(m.topic))
    if (['phx_join', 'heartbeat'].includes(m.event)) ws.send(JSON.stringify({ topic: m.topic, event: 'phx_reply', ref: m.ref, payload: { status: 'ok', response: { postgres_changes: [] } } }))
  }))
  const listen = spawn('psql', [url, '-qAt'], { stdio: ['pipe', 'pipe', 'ignore'] })
  children.push(listen)
  listen.stdin.write('listen realtime;\n')
  const pump = setInterval(() => listen.stdin.write('select 1 where false;\n'), 15)
  let buffer = ''
  listen.stdout.on('data', chunk => {
    buffer += chunk
    for (let m; (m = /Asynchronous notification "realtime" with payload "(\{.*?\})" received.*\n/.exec(buffer)); buffer = buffer.slice(m.index + m[0].length)) {
      const note = JSON.parse(m[1])
      state.waking++
      for (const [ws, topics] of joined) if (topics.has('realtime:' + note.topic)) ws.send(JSON.stringify({ topic: 'realtime:' + note.topic, event: 'broadcast', ref: null, payload: { type: 'broadcast', event: note.event, payload: note.payload } }))
    }
  })
  await new Promise(r => server.listen(port, '127.0.0.1', r))
  const fn = spawn(deno, ['run', '--no-config', '--node-modules-dir=none', '--no-lock', '-A', '--preload', join(HERE, 'model.ts'), join(HERE, '..', 'functions', 'ocade-app', 'index.ts')], {
    cwd: folder, stdio: process.env.STACK_LOG ? 'inherit' : 'ignore', env: { ...process.env, DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${fnPort}`, SUPABASE_URL: base, SUPABASE_ANON_KEY: anon, SUPABASE_SERVICE_ROLE_KEY: service,
      GEMINI_API_KEY: 'test', TEST_MODEL: base + '/model', TEST_PUSH: base + '/push', NO_PROXY: '127.0.0.1', ...vapid } })
  children.push(fn)
  await until(async () => (await fetch(`http://127.0.0.1:${restPort}/`)).ok, 'PostgREST')
  await until(async () => (await fetch(`http://127.0.0.1:${fnPort}/x`, { method: 'POST', body: '{}' })).status === 404, 'The Edge Function')

  /** A signed-in person: their token, a function caller and a table caller. */
  const person = (email, agent = 'Test browser') => {
    const id = psql(`insert into auth.users (email) values ('${email}') on conflict (email) do update set email = excluded.email returning id`)
    const sid = randomUUID()
    psql(`insert into auth.sessions (id, user_id, user_agent) values ('${sid}', '${id}', '${agent.replaceAll("'", '')}')`)
    const token = jwt({ sub: id, email, role: 'authenticated', session_id: sid })
    const call = async (route, body = {}, headers = {}) => {
      const r = await fetch(`${base}/functions/v1/ocade-app/${route}`, { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
      return { status: r.status, body: await r.json().catch(() => null) }
    }
    const rest = async (path, { method = 'GET', body, prefer } = {}) => {
      const r = await fetch(`${base}/rest/v1/${path}`, { method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(prefer ? { prefer } : {}) }, body: body && JSON.stringify(body) })
      return { status: r.status, body: await r.json().catch(() => null) }
    }
    return { id, sid, email, token, call, rest }
  }
  const device = async (route, body = {}, token = '', ip = '10.0.0.1') => {
    const r = await fetch(`${base}/functions/v1/ocade-app/${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })
    return { status: r.status, body: await r.json().catch(() => null) }
  }
  const stop = async () => {
    clearInterval(pump)
    for (const ws of sockets.clients) ws.terminate()
    server.closeAllConnections(); server.close()
    execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' })
    for (const c of children.reverse()) c.kill('SIGINT')
    await new Promise(r => setTimeout(r, 400))
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  return { base, anon, state, psql, person, device, stop }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await start()
  const p = s.person('tester@example.com')
  console.log(JSON.stringify({ base: s.base, anon: s.anon, user: p.id, token: p.token }))
  process.on('SIGINT', () => s.stop().then(() => process.exit(0)))
}
