// Test double for Supabase, used by app.spec.js: a signed-in session, two paired devices, a task queue and a
// chat endpoint that answers in Markdown. Nothing leaves the browser under test.
export const USER = { id: '00000000-0000-4000-8000-000000000001', email: 'tester@example.com', aud: 'authenticated', role: 'authenticated' }
const SESSION_KEY = 'sb-sazhgaisyhkdbrooycdv-auth-token'

const PAGE_ANSWER = 'Here is your page:\n\n```html\n<!doctype html><title>Hi</title><h1 id=hello>Hello from the canvas</h1>' +
  '<script>try { localStorage.setItem("x", "1"); document.body.dataset.storage = "open" } catch (e) { document.body.dataset.storage = "blocked" }</script>\n```'

export async function mockBackend(page, { answer = 'Here is **bold**, a list:\n\n- one\n- two\n\n```js\nconsole.log(1)\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |' } = {}) {
  const tasks = []
  const now = new Date().toISOString()
  const devices = [
    { id: 'pc-1', name: 'Studio PC', platform: 'windows', last_seen: now, created_at: now },
    { id: 'ph-1', name: 'Pixel', platform: 'android', last_seen: null, created_at: now }
  ]
  const calls = { chat: [] }
  const memory = []
  const connectors = []
  await page.addInitScript(([key, user]) => {
    if (localStorage.getItem(key)) return
    const exp = Math.floor(Date.now() / 1000) + 3600 * 24
    localStorage.setItem(key, JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user }))
    sessionStorage.setItem('ocade.setupAsked', '1')
  }, [SESSION_KEY, USER])
  await page.route('https://sazhgaisyhkdbrooycdv.supabase.co/**', async route => {
    const url = new URL(route.request().url())
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } })
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
    const p = url.pathname
    if (p.endsWith('/auth/v1/user')) return json(USER)
    if (p.endsWith('/functions/v1/ocade-app/chat')) {
      const body = JSON.parse(route.request().postData())
      calls.chat.push(body)
      await new Promise(r => setTimeout(r, 300))
      if (body.search) return json({ text: 'Fresh answer from the web.', sources: [{ url: 'https://example.com/news', title: 'Example News' }] })
      return json({ text: /make a page/i.test(body.messages.at(-1)?.text) ? PAGE_ANSWER : answer })
    }
    if (p.endsWith('/functions/v1/ocade-app/link-offer')) {
      calls.offer = (calls.offer || 0) + 1
      // The installed Companion redeems the claim a moment later: a new device appears.
      setTimeout(() => devices.push({ id: 'pc-2', name: 'New Laptop', platform: 'Windows', last_seen: new Date().toISOString(), created_at: now }), 600)
      return json({ claim: 'claim-abcdefghijklmnopqrstuvwxyz' })
    }
    if (p.endsWith('/functions/v1/ocade-app/link-approve')) {
      calls.approve = JSON.parse(route.request().postData())
      devices.push({ id: 'pc-3', name: 'Office Mac', platform: 'Darwin', last_seen: new Date().toISOString(), created_at: now })
      return json({ device: { id: 'pc-3', name: 'Office Mac' } })
    }
    if (p.endsWith('/functions/v1/ocade-app/delete-account')) {
      calls.deleted = JSON.parse(route.request().postData())
      return json({ deleted: true })
    }
    if (p.endsWith('/functions/v1/ocade-app/connector-add')) {
      const body = JSON.parse(route.request().postData())
      connectors.push({ id: 'cn-' + (connectors.length + 1), name: body.name, url: body.url, enabled: true, created_at: now })
      return json({ ok: true, tools: 3 })
    }
    if (p.endsWith('/rest/v1/ocade_app_connectors')) {
      if (route.request().method() === 'DELETE') connectors.splice(0)
      return json(route.request().method() === 'GET' ? connectors : null)
    }
    if (p.endsWith('/rest/v1/ocade_app_memory')) {
      const method = route.request().method()
      if (method === 'POST') memory.push({ id: 'm' + (memory.length + 1), ...JSON.parse(route.request().postData()), created_at: now })
      if (method === 'DELETE') memory.splice(0)
      return json(method === 'GET' ? memory : null, method === 'POST' ? 201 : 200)
    }
    if (p.endsWith('/rpc/ocade_my_staff')) return json([])
    if (p.endsWith('/rpc/ocade_app_pairing_code')) return json('AB12CD34')
    if (p.endsWith('/rpc/ocade_app_cancel_task')) {
      const t = tasks.find(x => x.id === JSON.parse(route.request().postData()).p_task)
      if (t) t.status = 'cancelled'
      return json(null)
    }
    if (p.endsWith('/rest/v1/ocade_app_devices')) return json(route.request().method() === 'DELETE' ? null : devices)
    if (p.endsWith('/rest/v1/ocade_app_usage')) return json({ calls: 12 })
    if (p.endsWith('/rest/v1/ocade_app_tasks')) {
      if (route.request().method() === 'POST') {
        const body = JSON.parse(route.request().postData())
        const t = { id: 'task-' + (tasks.length + 1), goal: body.goal, device_id: body.device_id, status: 'running', created_at: now,
          log: body.team
            ? [{ action: 'plan', note: 'Supervisor · Split into 2 parts', ok: true }, { action: 'plan', note: 'Advisor · No conflicts', ok: true },
                { action: 'write_file', note: 'Worker 1 · Writing notes.txt', ok: true }, { action: 'click', note: 'Worker 2 · Clicking', ok: false }]
            : [{ action: 'launch_app', note: 'Opening Excel', ok: true, output: 'Opened Excel' }], result: null }
        tasks.unshift(t)
        return json(t, 201)
      }
      return json(tasks)
    }
    return json({})
  })
  return { tasks, devices, calls, memory, connectors }
}
