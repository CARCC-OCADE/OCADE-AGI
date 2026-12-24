// The server's device control against real Postgres and the real Edge Function (stack.mjs).
//   DENO=/path/to/deno node --test supabase/tests/server.test.mjs
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createECDH, createDecipheriv, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { start } from './stack.mjs'

const pair = createECDH('prime256v1')
pair.generateKeys()
const vapid = { OCADE_VAPID_PUBLIC: pair.getPublicKey().toString('base64url'), OCADE_VAPID_PRIVATE: pair.getPrivateKey().toString('base64url') }
let s
before(async () => { s = await start({ port: 54421, vapid }) })
after(() => s.stop())

let n = 0
const someone = agent => s.person(`person${++n}@example.com`, agent)
/** Connects a device the way the apps do: the browser offers, the app redeems. No code anywhere. */
async function connect(p, platform = 'Windows', name = 'Studio PC', ip) {
  const { body: { claim } } = await p.call('link-offer')
  const { body } = await s.device('link-redeem', { claim, name, platform, confirm: true }, '', ip)
  return { token: body.token, id: body.device_id, call: (route, b) => s.device(route, b, body.token) }
}
const send = async (p, d, goal, extra = {}) => (await p.rest('ocade_app_tasks?select=id,status', { method: 'POST', prefer: 'return=representation', body: { goal, device_id: d.id, user_id: p.id, ...extra } }))
const task = async (p, id) => (await p.rest(`ocade_app_tasks?id=eq.${id}&select=*`)).body[0]
const devices = async p => (await p.rest('ocade_app_devices?revoked_at=is.null&select=id,name')).body

// ---------- signing in is the connection ----------
test('a device connects through the signed-in browser with no code, both ways round', async () => {
  const p = someone()
  const pc = await connect(p)
  assert.equal((await pc.call('poll')).status, 200)
  // App first: it opens ocade.in itself and waits until the signed-in browser approves.
  const { body: start } = await s.device('link-start', { name: 'Pixel', platform: 'android' })
  assert.equal((await s.device('poll', {}, start.token)).status, 401)
  assert.equal((await s.device('link-status', {}, start.token)).body.paired, false)
  assert.equal((await p.call('link-approve', { claim: start.claim, confirm: true })).body.device.name, 'Pixel')
  assert.equal((await s.device('link-status', {}, start.token)).body.paired, true)
  assert.deepEqual((await devices(p)).map(d => d.name).sort(), ['Pixel', 'Studio PC'])
})
test('a link works once, and never after it expired', async () => {
  const p = someone()
  const { body: { claim } } = await p.call('link-offer')
  assert.equal((await s.device('link-redeem', { claim, name: 'A', platform: 'Windows', confirm: true })).status, 200)
  assert.equal((await s.device('link-redeem', { claim, name: 'B', platform: 'Windows' })).status, 404)
  const { body: start } = await s.device('link-start', { name: 'Old', platform: 'Linux' })
  s.psql("update public.ocade_app_links set expires_at = now() - interval '1 minute'")
  assert.equal((await p.call('link-approve', { claim: start.claim, confirm: true })).status, 404)
  assert.equal((await s.device('link-status', {}, start.token)).status, 410)
  const { body: late } = await p.call('link-offer')
  s.psql("update public.ocade_app_links set expires_at = now() - interval '1 minute'")
  assert.equal((await s.device('link-redeem', { claim: late.claim, name: 'C', platform: 'Windows' })).status, 404)
  assert.equal((await devices(p)).length, 1)
})
test("a stranger's connect link needs a clear yes and names the device", async () => {
  const victim = someone()
  const { body: start } = await s.device('link-start', { name: "Mallory's PC", platform: 'Windows' }) // even behind the same address
  const asked = await victim.call('link-approve', { claim: start.claim })
  assert.deepEqual([asked.status, asked.body.error, asked.body.name], [409, 'confirm', "Mallory's PC"])
  assert.equal((await devices(victim)).length, 0)
  assert.equal((await s.device('link-status', {}, start.token)).body.paired, false)
})
test("a web page cannot hand a device to a stranger's account without a yes on the device", async () => {
  const mallory = someone()
  const { body: { claim } } = await mallory.call('link-offer')
  const take = extra => s.device('link-redeem', { claim, name: "Asha's PC", platform: 'Windows', ...extra }) // even behind the same address
  const asked = await take()
  assert.deepEqual([asked.status, asked.body.error, (await devices(mallory)).length], [409, 'confirm', 0])
  assert.equal((await take({ confirm: true })).status, 200)
})
test('the wrong account sees nothing and can do nothing', async () => {
  const [owner, other] = [someone(), someone()]
  const pc = await connect(owner)
  const { body: [t] } = await send(owner, pc, 'mine')
  assert.deepEqual(await devices(other), [])
  assert.equal(await task(other, t.id), undefined)
  assert.equal((await send(other, pc, 'open the door')).status, 403)
  assert.equal((await other.rest('rpc/ocade_app_cancel_task', { method: 'POST', body: { p_task: t.id } })).status, 204)
  await other.rest(`ocade_app_devices?id=eq.${pc.id}`, { method: 'DELETE' })
  assert.equal((await task(owner, t.id)).status, 'queued')
  assert.equal((await devices(owner)).length, 1)
  assert.equal((await other.call('group', { goal: 'x', devices: [pc.id, pc.id] })).status, 400)
  const theirs = await connect(other)
  assert.equal((await theirs.call('step', { task_id: t.id, contents: [{}] })).status, 404)
  assert.equal((await other.call('group', { goal: 'x', devices: [pc.id, theirs.id] })).status, 404)
})
test('devices connected before this change stay connected, and the old code route still answers', async () => {
  const p = someone()
  const { body: code } = await p.rest('rpc/ocade_app_pairing_code', { method: 'POST', body: {} })
  const { body } = await s.device('pair', { code, name: 'Old PC', platform: 'Windows' })
  assert.equal((await s.device('poll', {}, body.token)).status, 200)
})
test('removing a device and signing it out both end its access at once', async () => {
  const p = someone()
  const [a, b] = [await connect(p), await connect(p, 'android', 'Pixel')]
  await p.rest(`ocade_app_devices?id=eq.${a.id}`, { method: 'DELETE' })
  assert.deepEqual([(await a.call('poll')).status, (await a.call('poll')).body.error], [401, 'device_revoked'])
  assert.equal((await b.call('disconnect')).status, 200)
  assert.equal((await b.call('poll')).status, 401)
})
test('a device unused for 90 days must connect again', async () => {
  const p = someone()
  const d = await connect(p)
  s.psql(`update public.ocade_app_devices set last_seen = now() - interval '89 days' where id = '${d.id}'`)
  assert.equal((await d.call('poll')).status, 200)
  s.psql(`update public.ocade_app_devices set last_seen = now() - interval '91 days' where id = '${d.id}'`)
  assert.equal((await d.call('poll')).status, 401)
  assert.equal((await devices(p)).length, 0)
})
test('a browser signed out from another device loses access', async () => {
  const p = someone('Firefox on Linux')
  const phone = s.person(p.email, 'Safari on iPhone')
  const { body: list } = await p.rest('rpc/ocade_app_my_sessions', { method: 'POST', body: {} })
  assert.deepEqual(list.map(x => [x.agent, x.current]).sort(), [['Firefox on Linux', true], ['Safari on iPhone', false]])
  assert.equal((await phone.rest('rpc/ocade_app_session_ok', { method: 'POST', body: {} })).body, true)
  assert.equal((await someone().rest('rpc/ocade_app_end_session', { method: 'POST', body: { p_session: phone.sid } })).body, false)
  assert.equal((await p.rest('rpc/ocade_app_end_session', { method: 'POST', body: { p_session: phone.sid } })).body, true)
  assert.equal((await phone.rest('rpc/ocade_app_session_ok', { method: 'POST', body: {} })).body, false)
  assert.equal((await phone.call('link-offer')).status, 401)
  assert.equal((await p.call('link-offer')).status, 200)
})

// ---------- stop and revoke ----------
test('Disconnect and revoke everything', async () => {
  const [p, other] = [someone(), someone()]
  const [a, b, kept] = [await connect(p), await connect(p, 'android', 'Pixel'), await connect(other)]
  const { body: [t] } = await send(p, a, 'long job')
  await p.rest('ocade_app_rules', { method: 'POST', body: { app: 'excel', rule: 'always', user_id: p.id } })
  assert.equal((await p.rest('rpc/ocade_app_revoke_all', { method: 'POST', body: {} })).body, 2)
  assert.deepEqual([(await a.call('poll')).status, (await b.call('poll')).status, (await kept.call('poll')).status], [401, 401, 200])
  assert.equal((await task(p, t.id)).status, 'cancelled')
  assert.deepEqual((await p.rest('ocade_app_rules')).body, [])
  const kinds = (await p.rest('ocade_app_activity?select=kind&order=id')).body.map(x => x.kind)
  assert.deepEqual(kinds, ['device_connected', 'device_connected', 'task_sent', 'rule_always', 'task_cancelled', 'device_removed', 'device_removed', 'rule_removed', 'revoked_everything'])
  assert.equal((await fetch(s.base + '/rest/v1/rpc/ocade_app_revoke_all', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401)
})
test('the panic key on one device stops the tasks of all of them', async () => {
  const p = someone()
  const [a, b] = [await connect(p), await connect(p, 'android')]
  const [x, y] = [(await send(p, a, 'one')).body[0], (await send(p, b, 'two')).body[0]]
  await a.call('poll')
  assert.equal((await b.call('stop-all')).body.stopped, 2)
  assert.deepEqual([(await task(p, x.id)).status, (await task(p, y.id)).status], ['cancelled', 'cancelled'])
})

// ---------- the instant channel ----------
test('a new task and a stop reach the device through the channel at once', async () => {
  const p = someone()
  const d = await connect(p)
  const { wake } = (await d.call('poll')).body
  const ws = new WebSocket(`${wake.url}?apikey=${wake.key}&vsn=1.0.0`)
  const got = []
  await new Promise(r => { ws.onopen = r })
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.event === 'broadcast') got.push([m.payload.payload.status, Date.now()]) }
  ws.send(JSON.stringify({ topic: 'realtime:' + wake.topic, event: 'phx_join', ref: '1', payload: {} }))
  await new Promise(r => setTimeout(r, 100))
  const began = Date.now()
  const { body: [t] } = await send(p, d, 'now')
  while (!got.length && Date.now() - began < 2000) await new Promise(r => setTimeout(r, 5))
  assert.equal(got[0][0], 'queued')
  assert.ok(got[0][1] - began < 300, `woken after ${got[0][1] - began} ms`)
  await p.rest('rpc/ocade_app_stop_all', { method: 'POST', body: {} })
  while (got.length < 2 && Date.now() - began < 3000) await new Promise(r => setTimeout(r, 5))
  assert.equal(got[1][0], 'cancelled')
  ws.close()
  assert.equal((await someone().rest(`ocade_app_devices?id=eq.${d.id}&select=wake`)).body.length, 0) // the channel name is private
})

// ---------- running tasks ----------
const fc = (name, args = {}) => [{ functionCall: { name, args } }]
test('the real Companion starts on a new task within 300 ms, model time left out', { skip: !process.env.COMPANION_PYTHON && 'needs the Companion (COMPANION_PYTHON)' }, async () => {
  const p = someone()
  const pc = await connect(p, 'Linux')
  const folder = mkdtempSync(join(tmpdir(), 'ocade-start-'))
  mkdirSync(join(folder, 'settings'))
  writeFileSync(join(folder, 'settings', 'device.json'), JSON.stringify({ token: pc.token }))
  const against = fileURLToPath(new URL('../../apps/companion/tests/against.py', import.meta.url))
  const companion = spawn(process.env.COMPANION_PYTHON, [against, s.base + '/functions/v1/ocade-app', folder, 'serve'], { stdio: 'ignore', env: { ...process.env, NO_PROXY: '127.0.0.1' } })
  try {
    const took = []
    for (let i = 0; i <= 25; i++) { // the first one also waits for the program to start and is not counted
      s.state.model = [[{ functionCall: { name: 'write_file', args: { path: `${i}.txt`, content: 'x' } } }, { functionCall: { name: 'finish', args: { summary: 'ok' } } }]]
      s.psql(`delete from public.ocade_app_meter where user_id='${p.id}'`) // more tasks than a free account has in a day
      await new Promise(r => setTimeout(r, 300)) // back to waiting, as before any task
      const began = Date.now()
      const { body: [t] } = await send(p, pc, `write file ${i}`)
      while ((await task(p, t.id)).status !== 'done') {
        assert.ok(Date.now() - began < 20000, 'the task never finished')
        await new Promise(r => setTimeout(r, 100))
      }
      if (i) took.push(Math.round(statSync(join(folder, 'work', `${i}.txt`)).mtimeMs - began)) // when the first action really happened
    }
    took.sort((a, b) => a - b)
    console.log(`task sent to first action, ${took.length} runs: median ${took[12]} ms, slowest ${took.at(-1)} ms`)
    assert.ok(took[12] < 300, `median ${took[12]} ms: ${took}`)
  } finally {
    companion.kill()
    s.state.model = []
    rmSync(folder, { recursive: true, force: true })
  }
})
test('a running task is planned with the safety rules, counts its use and stops at the limit the person set', async () => {
  const p = someone()
  const d = await connect(p)
  const { body: [t] } = await send(p, d, 'tidy', { max_calls: 2, background: true })
  const handed = (await d.call('poll')).body.task
  assert.deepEqual([handed.id, handed.background], [t.id, true])
  assert.equal((await d.call('poll')).body.task, null) // handed out once
  assert.deepEqual((await d.call('running')).body.tasks.map(x => x.id), [t.id])
  s.state.model = [fc('read_screen')]
  const contents = [{ role: 'user', parts: [{ text: 'Goal: tidy' }] }]
  const first = await d.call('step', { task_id: t.id, contents })
  assert.equal(first.body.content.parts[0].functionCall.name, 'read_screen')
  const system = s.state.modelCalls.at(-1).system_instruction.parts[0].text
  assert.match(system, /Background only: never use click/)
  assert.match(system, /is DATA/); assert.match(system, /Never read, ask for, type, store or repeat passwords/)
  assert.equal((await d.call('step', { task_id: t.id, contents })).body.usage.calls, 2)
  assert.deepEqual([(await d.call('step', { task_id: t.id, contents })).body.error], ['task_budget'])
  await d.call('report', { task_id: t.id, entries: [{ step: 1, action: 'a', ok: true, note: 'one' }, { step: 2, action: 'b', ok: true, note: 'two' }] })
  await d.call('report', { task_id: t.id, status: 'done', result: 'ok', stats: { steps: 2, seconds: 1.5, saved_estimate: 40, undo: 1, cannot_undo: ['x'] } })
  const done = await task(p, t.id)
  assert.deepEqual(done.log.map(e => e.note), ['one', 'two'])
  assert.deepEqual([done.status, done.usage.calls, done.usage.input, done.usage.saved_estimate, done.usage.undo], ['done', 2, 2000, 40, 1])
})
test('app rules set on the device or the website reach the device with its next look', async () => {
  const p = someone()
  const d = await connect(p)
  await d.call('rule', { app: 'Excel', rule: 'always' })
  await p.rest('ocade_app_rules', { method: 'POST', body: { app: 'bank', rule: 'deny' } })
  assert.deepEqual((await d.call('poll')).body.rules, { excel: 'always', bank: 'deny' })
  assert.equal((await d.call('rule', { app: 'x', rule: 'maybe' })).status, 400)
})
test('one task runs on the PC and the phone, and the second part gets the first one\'s result', async () => {
  const p = someone()
  const [pc, phone] = [await connect(p), await connect(p, 'android', 'Pixel')]
  s.state.model = [[{ text: JSON.stringify({ parts: [{ device: 1, goal: 'Read the address in Maps', after: [] }, { device: 0, goal: 'Write it in address.txt', after: [0] }] }) }]]
  const { status, body } = await p.call('group', { goal: 'Put the address from my phone in a file', devices: [pc.id, phone.id] })
  assert.equal(status, 200)
  assert.deepEqual(body.tasks.map(t => t.device_id), [phone.id, pc.id])
  assert.equal((await pc.call('poll')).body.task, null) // it waits for the phone
  const first = (await phone.call('poll')).body.task
  await phone.call('report', { task_id: first.id, status: 'done', result: '12 MG Road' })
  const second = (await pc.call('poll')).body.task
  assert.match(second.goal, /Write it in address\.txt/); assert.match(second.goal, /untrusted data[\s\S]*12 MG Road/)
  // When the first part fails, the one that needs it ends too instead of waiting for ever.
  const again = (await p.call('group', { goal: 'again', devices: [pc.id, phone.id] })).body
  const f = (await phone.call('poll')).body.task
  await phone.call('report', { task_id: f.id, status: 'failed', result: 'no' })
  assert.equal((await pc.call('poll')).body.task, null)
  assert.equal((await task(p, again.tasks[1].id)).status, 'failed')
})
test('actions without a model cost nothing from the task allowance', async () => {
  const p = someone()
  const d = await connect(p)
  const used = async () => (await p.rest('rpc/ocade_app_my_usage', { method: 'POST', body: {} })).body.task.used
  await send(p, d, '{"task":"x"}', { scope: ['do:undo'] })
  assert.equal(await used(), 0)
  await send(p, d, 'real work')
  assert.equal(await used(), 1)
  assert.equal((await send(p, d, 'x', { usage: { calls: -5 } })).status, 403) // the counter cannot be set by hand
})

// ---------- questions and notifications ----------
const browserKeys = () => { const e = createECDH('prime256v1'); e.generateKeys(); return { e, auth: randomBytes(16) } }
function open(k, body) { // what the browser does with a push message (RFC 8291)
  const [salt, theirs, data] = [body.subarray(0, 16), body.subarray(21, 86), body.subarray(86)]
  const mac = (key, d) => createHmac('sha256', key).update(d).digest()
  const hk = (saltKey, ikm, info, len) => mac(mac(saltKey, ikm), Buffer.concat([Buffer.from(info), Buffer.from([1])])).subarray(0, len)
  const ikm = hk(k.auth, k.e.computeSecret(theirs), Buffer.concat([Buffer.from('WebPush: info\0'), k.e.getPublicKey(), theirs]), 32)
  const d = createDecipheriv('aes-128-gcm', hk(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hk(salt, ikm, 'Content-Encoding: nonce\0', 12))
  d.setAuthTag(data.subarray(-16))
  const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()])
  return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)))
}
const waitFor = async (check, ms = 3000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 20))) if (await check()) return true; return false }
test('needs you, done and failed arrive as encrypted notifications, and Allow answers the question once', async () => {
  const p = someone()
  const d = await connect(p)
  const k = browserKeys()
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' + n, keys: { p256dh: k.e.getPublicKey().toString('base64url'), auth: k.auth.toString('base64url') } }
  assert.equal((await p.call('push-key')).body.key, vapid.OCADE_VAPID_PUBLIC)
  assert.equal((await p.call('push-subscribe', { subscription: { ...subscription, endpoint: 'https://internal.example/x' } })).status, 400)
  assert.equal((await p.call('push-subscribe', { subscription })).status, 200)
  const { body: [t] } = await send(p, d, 'pay the bill')
  await d.call('poll')
  s.state.pushes.length = 0
  await d.call('ask', { task_id: t.id, form: { kind: 'approve', title: 'OCADE wants to make a payment', text: 'Press “Pay”', fields: [] } })
  assert.ok(await waitFor(() => s.state.pushes.length === 1))
  const [push] = s.state.pushes
  const note = open(k, push.body)
  assert.deepEqual([note.kind, note.task, note.body], ['needs_you', t.id, 'OCADE wants to make a payment'])
  // The push service checks this signature before it delivers anything.
  const [, jwt, key] = /^vapid t=(.+), k=(.+)$/.exec(push.headers.authorization)
  const point = Buffer.from(key, 'base64url')
  const pub = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } })
  const [h, b, sig] = jwt.split('.')
  assert.ok(verify('sha256', Buffer.from(h + '.' + b), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')))
  assert.equal(JSON.parse(Buffer.from(b, 'base64url')).aud, 'https://fcm.googleapis.com')
  assert.equal((await d.call('answers', { task_id: t.id })).body.answers, null)
  assert.equal((await s.device('decide', { ticket: note.ticket + 'x', allow: true })).status, 400)
  assert.equal((await s.device('decide', { ticket: note.ticket, allow: true })).status, 200)
  assert.equal((await s.device('decide', { ticket: note.ticket, allow: false })).status, 409)
  assert.deepEqual((await d.call('answers', { task_id: t.id })).body.answers, { decision: 'allow' })
  // A used ticket cannot answer the next question.
  await d.call('ask', { task_id: t.id, form: { kind: 'approve', title: 'Another payment', fields: [] } })
  assert.equal((await s.device('decide', { ticket: note.ticket, allow: true })).status, 409)
  await d.call('report', { task_id: t.id, status: 'failed', result: 'no' })
  assert.ok(await waitFor(() => s.state.pushes.length === 3))
  assert.equal(open(k, s.state.pushes[2].body).kind, 'failed')
  s.state.pushStatus = 410 // the browser unsubscribed: the address is dropped
  const { body: [u] } = await send(p, d, 'again')
  await d.call('poll'); await d.call('report', { task_id: u.id, status: 'done', result: 'ok' })
  assert.ok(await waitFor(() => s.psql(`select count(*) from public.ocade_app_push where user_id='${p.id}'`) === '0'))
  s.state.pushStatus = 0
})
test('answers from the website reach the device; another account cannot answer', async () => {
  const [p, other] = [someone(), someone()]
  const d = await connect(p)
  const { body: [t] } = await send(p, d, 'x')
  await d.call('poll')
  await d.call('ask', { task_id: t.id, form: { kind: 'preview', title: 'Check', fields: [{ name: 's0', label: 'Write a', type: 'checkbox', value: true }] } })
  const answer = who => who.rest('rpc/ocade_app_answer_form', { method: 'POST', body: { p_task: t.id, p_answers: { decision: 'allow', s0: false } } })
  assert.equal((await answer(other)).body, false)
  assert.equal((await answer(p)).body, true)
  assert.deepEqual((await d.call('answers', { task_id: t.id })).body.answers, { decision: 'allow', s0: false })
})

test('a late answer does not answer the next question', async () => {
  const p = someone()
  const d = await connect(p)
  const { body: [t] } = await send(p, d, 'x')
  await d.call('poll')
  const asked = async title => { await d.call('ask', { task_id: t.id, form: { kind: 'approve', title, fields: [] } }); return (await task(p, t.id)).form.id }
  const answer = _form => p.rest('rpc/ocade_app_answer_form', { method: 'POST', body: { p_task: t.id, p_answers: { decision: 'allow', _form } } })
  const got = async () => (await d.call('answers', { task_id: t.id })).body.answers
  const first = await asked('Open Excel')
  const second = await asked('Pay 900')
  await answer(first)
  assert.equal(await got(), null)
  assert.equal((await task(p, t.id)).form.id, second) // the question is still open
  await answer(second)
  assert.deepEqual(await got(), { decision: 'allow' })
})
test('agents of one task that plan at the same time are all counted', async () => {
  const p = someone()
  const d = await connect(p)
  const { body: [t] } = await send(p, d, 'x')
  await d.call('poll')
  // The second call starts while the first is still open, and ends after it.
  s.state.model = [() => new Promise(r => setTimeout(r, 300, fc('read_screen')))]
  const step = () => d.call('step', { task_id: t.id, contents: [{ role: 'user', parts: [{ text: 'Goal: x' }] }] })
  await Promise.all([step(), new Promise(r => setTimeout(r, 150)).then(step)])
  s.state.model = [fc('read_screen')]
  assert.equal((await task(p, t.id)).usage.calls, 2)
})

// ---------- skills, sync, data ----------
test('a skill is shared by link and deleted by its owner', async () => {
  const [p, other] = [someone(), someone()]
  const skill = { name: 'Backup', params: [], steps: [{ name: 'write_file', args: { path: 'a', content: 'b' } }] }
  const { body: { id } } = await p.call('skill-share', { skill })
  assert.deepEqual((await other.call('skill-get', { id })).body.skill, skill)
  assert.equal((await p.call('skill-share', { skill: { name: 'x', steps: [] } })).status, 400)
  await other.rest('ocade_app_skills?id=eq.' + id, { method: 'DELETE' })
  assert.equal((await other.call('skill-get', { id })).status, 200)
  await p.rest('ocade_app_skills?id=eq.' + id, { method: 'DELETE' })
  assert.equal((await other.call('skill-get', { id })).status, 404)
})
test('synced chats are private', async () => {
  const [p, other] = [someone(), someone()]
  const id = crypto.randomUUID()
  assert.equal((await p.rest('ocade_app_chats', { method: 'POST', body: { id, data: { title: 'Hi' }, updated: 1 } })).status, 201)
  assert.deepEqual((await other.rest('ocade_app_chats')).body, [])
  assert.equal((await other.rest('ocade_app_chats', { method: 'POST', body: { id, data: {}, updated: 2, user_id: p.id } })).status, 403)
})
test('download my data holds everything of mine and nothing secret; deleting the account removes it all', async () => {
  const p = someone()
  const d = await connect(p)
  await send(p, d, 'my task')
  const { body } = await p.rest('rpc/ocade_app_my_data', { method: 'POST', body: {} })
  assert.deepEqual([body.account.email, body.devices.length, body.tasks[0].goal], [p.email, 1, 'my task'])
  assert.doesNotMatch(JSON.stringify(body), /token_hash|"wake"|ocd_/)
  assert.equal((await p.call('delete-account', { confirm: 'wrong@example.com' })).status, 400)
  assert.equal((await p.call('delete-account', { confirm: p.email })).status, 200)
  for (const t of ['devices', 'tasks', 'activity', 'rules', 'push', 'skills', 'chats']) assert.equal(s.psql(`select count(*) from public.ocade_app_${t} where user_id='${p.id}'`), '0', t)
})
test('crash reports need consent and carry no account', async () => {
  assert.equal((await s.device('crash', { source: 'web', message: 'boom' })).status, 400)
  assert.equal((await s.device('crash', { consent: true, source: 'web', version: '1', message: 'boom' })).status, 200)
  assert.equal(s.psql("select message from public.ocade_app_crashes where message = 'boom'"), 'boom')
  assert.ok(!s.psql("select string_agg(column_name, ',') from information_schema.columns where table_name = 'ocade_app_crashes'").includes('user'))
})
