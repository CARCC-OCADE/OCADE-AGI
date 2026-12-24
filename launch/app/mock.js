// Test double for Supabase, used by app.spec.js: a signed-in session, two paired devices, a task queue and a
// chat endpoint that answers in Markdown. Nothing leaves the browser under test.
export const USER = { id: '00000000-0000-4000-8000-000000000001', email: 'tester@example.com', aud: 'authenticated', role: 'authenticated' }
const SESSION_KEY = 'sb-sazhgaisyhkdbrooycdv-auth-token'

const PAGE_ANSWER = 'Here is your page:\n\n```html\n<!doctype html><title>Hi</title><h1 id=hello>Hello from the canvas</h1>' +
  '<script>try { localStorage.setItem("x", "1"); document.body.dataset.storage = "open" } catch (e) { document.body.dataset.storage = "blocked" }</script>\n```'

/** Opens the settings behind the "+" of the message box and presses one, as a person does. */
export async function option(page, name) {
  await page.getByRole('button', { name: 'Add, make or do' }).click()
  await page.getByRole('menuitem', { name: 'Options for this chat' }).click()
  await page.locator('#menu [role^=menuitem]').filter({ hasText: name }).click()
}

/** A model that takes the action the words ask for, as a real one would; tests give their own plan where it matters. */
function plan(work) {
  const wish = work.slice(work.lastIndexOf('\nWish: ') + 7)
  if (/make a page/i.test(wish)) return PAGE_ANSWER // an answer in words, not a plan
  const can = name => work.includes(`{"name":"${name}"`)
  const steps = /\?$/.test(wish) ? []
    : can('make_deck') ? [{ name: 'make_deck', args: { name: 'Shop plan', slides: [{ layout: 'title', title: 'Shop plan', subtitle: 'For the family' }, { layout: 'content', title: 'Next steps', bullets: ['Order rice', 'Paint the door'], notes: 'Say thanks.' }] } }]
      : can('make_sheet') ? [{ name: 'make_sheet', args: { name: 'Shop budget', sheets: [work.includes('\nf1: spreadsheet') ? { name: 'Budget', data: 'f1', set: { C1: 'Double' }, fill: [{ range: 'C2:C', formula: '=B2*2' }] } : { name: 'Budget', rows: [['Item', 'Cost'], ['Rice', '40'], ['Oil', '60'], ['Total', '=SUM(B2:B3)']] }] } }]
        : can('make_doc') ? [{ name: 'make_doc', args: { name: 'Shop letter', text: '# Dear neighbours\n\nThe shop opens on Monday.\n\nSee you there.' } }]
          : can('make_tool') ? [{ name: 'make_tool', args: { name: 'Tip calculator', html: '<!doctype html><title>Tips</title><h1 id="hello">Tips</h1>' } }]
            : can('change_picture') ? [{ name: 'change_picture', args: { file: work.includes('\nf1: picture') ? 'f1' : 'open', prompt: wish } }]
              : can('make_picture') ? [{ name: 'make_picture', args: { prompt: wish } }] : []
  return JSON.stringify({ do: steps, say: steps.length ? 'It is ready.' : 'The shop opens on Monday.' })
}

export async function mockBackend(page, { signedOut = false, fresh = false, staff = false, flags = {}, notices = [], answer = 'Here is **bold**, a list:\n\n- one\n- two\n\n```js\nconsole.log(1)\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |' } = {}) {
  const tasks = []
  const now = new Date().toISOString()
  const devices = [
    { id: 'pc-1', name: 'Studio PC', platform: 'windows', last_seen: now, created_at: now, apps: ['Microsoft Excel - budget.xlsx', 'Google Chrome - Gmail', 'Blender'],
      state: { version: '0.2.0', permissions: { screen: 'allowed', accessibility: 'denied', startup: 'allowed' },
        skills: [{ id: 'sk-1', name: 'Weekly report', steps: 4, params: [{ name: 'week', label: 'Week', default: '' }] }, { id: 'sk-2', name: 'Tidy Downloads', steps: 2, params: [] }],
        automations: [{ id: 'au-1', skill: 'sk-1', name: 'Weekly report', when: 'At 09:00, Mon', on: false }], index: { files: 120, folders: ['/home/me/Documents'] } } },
    { id: 'ph-1', name: 'Pixel', platform: 'android', last_seen: null, created_at: now }
  ]
  const calls = { translate: [], password: [], chat: [], terms: 0, tour: 0, enhance: [], share: [], admin: [], answers: [] }
  const site = [
    { key: 'flags', value: { online_chat: true, offline_chat: true, control: true, swarm: true, web_search: true, voice: true, attachments: true, enhance: true, share: true, byok: true, connectors: true, canvas: true, signups: true, maintenance: false, ...flags } },
    { key: 'models', value: { default: 'gemini-3.5-flash-lite', choices: [{ id: 'ocade', label: 'OCADE', model: 'gemini-3.5-flash-lite' }, { id: 'ocade-pro', label: 'OCADE Pro', model: 'gemini-pro-latest' }] } },
    { key: 'limits', value: { window_minutes: 388, free: { chat: 28, task: 10 }, pro: { chat: 100, task: 100 } } },
    { key: 'terms', value: { version: '2026-12-17' } }
  ]
  const rules = [{ app: 'excel', rule: 'always' }]
  const sessions = [{ id: 's-1', created_at: now, last_seen: now, agent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140', current: true }, { id: 's-2', created_at: now, last_seen: now, agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0) Safari/604', current: false }]
  const chats = []
  // What the computer answers to an action without a model (device-actions.js).
  const ACTIONS = { undo: () => 'Put back 1 file: report.txt', timeline: () => JSON.stringify([
    { task: 'task-1', step: 2, at: Date.now() / 1000, agent: '', action: 'write_file', files: ['report.txt'], before: '', after: '', forever: '', undone: false },
    { task: 'task-1', step: 3, at: Date.now() / 1000 - 60, agent: 'Worker 1', action: 'invoke', files: [], before: '', after: 'click Button Send', forever: 'A message or upload that was sent cannot be taken back.', undone: false }]),
    skill: v => `Ran with ${JSON.stringify(v.values)}`, teach: v => (v.stop ? JSON.stringify({ id: 'sk-3', name: v.name, steps: 3, params: [{ name: 'a' }] }) : v.cancel ? 'Recording cancelled. Nothing was saved.' : 'Recording. Do the job once, then select Finish.'),
    export: () => JSON.stringify({ skill: { name: 'Weekly report', params: [], steps: [{ name: 'write_file', args: { path: 'a', content: 'b' } }] }, permissions: ['Create or change files in your OCADE folder'], problems: [] }),
    import: () => 'Added “Backup”. It can: Create or change files in your OCADE folder', forget: () => 'Deleted.', automation: v => ('on' in v ? (v.on ? 'On.' : 'Off.') : v.remove ? 'Removed.' : 'Saved: At 09:00, every day. It is off until you switch it on.'),
    index: () => 'Your private index holds 120 files (3 read now). It stays on this computer.', reveal: () => 'opened the folder of invoice.pdf', settings: () => 'Opened the settings page on the computer.',
    ask: () => '1. /home/me/Documents/invoice.pdf (changed 2026-03-12)\n   Invoice 42 from Acme' }
  const usage = { plan: 'free', window_start: now, window_end: new Date(Date.now() + 3 * 3600e3).toISOString(), chat: { used: 7, limit: 28 }, task: { used: 1, limit: 10 } }
  const memory = []
  const connectors = []
  if (!signedOut) await page.addInitScript(([key, user]) => {
    if (window !== window.top || localStorage.getItem(key)) return
    const exp = Math.floor(Date.now() / 1000) + 3600 * 24
    localStorage.setItem(key, JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user }))
    sessionStorage.setItem('ocade.setupAsked', '1')
  }, [SESSION_KEY, USER])
  await page.route('https://sazhgaisyhkdbrooycdv.supabase.co/**', async route => {
    const url = new URL(route.request().url())
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } })
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
    const p = url.pathname
    if (p.endsWith('/auth/v1/token') && url.searchParams.get('grant_type') === 'password') {
      const body = route.request().postDataJSON()
      if (body.password !== 'correct horse battery') return json({ code: 'invalid_credentials', error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400)
      return json({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user: USER })
    }
    if (p.endsWith('/auth/v1/user') && route.request().method() === 'PUT') {
      calls.password.push(route.request().postDataJSON().password)
      return json(USER)
    }
    if (p.endsWith('/auth/v1/user')) return json(USER)
    if (p.endsWith('/functions/v1/ocade-app/image')) {
      calls.image = (calls.image || 0) + 1
      ;(calls.pictures ||= []).push(route.request().postDataJSON())
      if (calls.imageDown) return json({ error: 'unavailable' }, 503)
      return json({ key: calls.byok ? 'own' : 'ocade', image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR4nGM4IafxHxkzkC4AAFaoINHFgNW/AAAAAElFTkSuQmCC' })
    }
    if (p.endsWith('/functions/v1/ocade-app/translate')) {
      const body = route.request().postDataJSON()
      calls.translate.push(body)
      return json({ strings: body.strings.map(s => 'ت ' + s) })
    }
    if (p.endsWith('/functions/v1/ocade-app/chat')) {
      const body = JSON.parse(route.request().postData())
      calls.chat.push(body)
      await new Promise(r => setTimeout(r, 300))
      if (body.search) return json({ text: 'Fresh answer from the web.', sources: [{ url: 'https://example.com/news', title: 'Example News' }] })
      const ask = body.messages.at(-1)?.text || ''
      if (ask.endsWith('File a bug')) {
        if (!body.resume) return json({ text: '', activity: [], resume: 'sealed', approve: [{ server: 'Linear', title: 'Create issue', args: '{\n "title": "Login fails"\n}' }] })
        return json({ text: body.allow ? 'Filed as OCA-12.' : 'I did not file it.', activity: ['Linear: Create issue'] })
      }
      const work = body.messages.find(m => m.text?.startsWith('You work inside OCADE.'))?.text
      if (work) return json({ key: calls.byok ? 'own' : 'ocade', text: calls.plan ? await calls.plan(work, body) : plan(work) })
      if (ask.startsWith('You are a digital artist working')) return json({ text: '```json\n' + JSON.stringify({ width: 600, height: 400, steps: [
        { tool: 'gradient', type: 'linear', x1: 0, y1: 0, x2: 0, y2: 400, from: '#0f172a', to: '#312e81' },
        { tool: 'layer', name: 'Sun' },
        { tool: 'shape', type: 'ellipse', x: 220, y: 80, w: 160, h: 160, fill: { from: '#f59e0b', to: '#ef4444', angle: 90 } },
        { tool: 'style', glow: { color: '#fbbf24', blur: 30 } },
        { tool: 'layer', name: 'Hills' },
        { tool: 'brush', points: [[0, 330], [150, 300], [300, 320], [450, 290], [600, 320]], size: 60, color: '#064e3b', hardness: 0.9 },
        { tool: 'text', text: 'Golden Hour', x: 300, y: 380, size: 48, weight: 800, color: '#ffffff', align: 'center', name: 'Title' },
        { tool: 'photo', prompt: 'a red sports car' },
        { tool: 'bogus', x: 1 },
        { tool: 'filter', name: 'vignette', params: { amount: 30 } }] }) + '\n```' })
      if (ask.startsWith('You are a digital artist editing')) {
        calls.studioEdit = body
        return json({ text: '{"steps":[{"tool":"use","layer":"Sun"},{"tool":"adjust","name":"hueSaturation","params":{"hue":120}}]}' })
      }
      if (ask.startsWith('You are a professional video editor')) return json({ text: '[{"start":0.2,"end":1.0,"caption":"Hook"},{"start":1.5,"end":2.4,"caption":"Punchline"},{"start":5,"end":99}]' })
      if (ask.startsWith('Write 12 flashcards')) return json({ text: 'Q: What do plants make in photosynthesis?\nA: Glucose and oxygen [S1]\n\nQ: Where does it happen?\nA: In chloroplasts [S1]' })
      if (ask.startsWith('Question:')) return json({ text: 'Chloroplasts hold chlorophyll [S1].' })
      if (ask.startsWith('You are the Planner')) return json({ text: '1. Add a counter to app.js\n2. Show it in index.html' })
      if (ask.startsWith('You are the Coder')) return json({ text: 'Added a counter.\n\n```file:counter.js\nlet n = 0\nconsole.log(\'count\', ++n)\n```' })
      if (ask.startsWith('You are the Reviewer')) return json({ text: 'Looks good: the counter logs once.' })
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
      connectors.push({ id: 'cn-' + (connectors.length + 1), name: body.name, url: body.url, enabled: true, status: 'ready', approval: 'ask', created_at: now })
      return json({ ok: true, tools: 3 })
    }
    if (p.endsWith('/functions/v1/ocade-app/plugin-connect')) {
      const body = JSON.parse(route.request().postData())
      if (body.url.includes('githubcopilot')) return json({ error: 'needs_token' }, 422)
      if (body.signIn) {
        calls.connect = body
        // The service's own sign-in page, reduced to its redirect back.
        return json({ authorize: new URL(page.url()).origin + '/plugins/callback?code=good-code&state=st-1' })
      }
      connectors.push({ id: 'cn-' + (connectors.length + 1), name: body.name, url: body.url, enabled: true, status: 'ready', approval: 'ask', created_at: now })
      return json({ ok: true, tools: 5 })
    }
    if (p.endsWith('/functions/v1/ocade-app/plugin-finish')) {
      const body = JSON.parse(route.request().postData())
      ;(calls.finish ||= []).push(body)
      if (calls.finish.length > 1 || body.code !== 'good-code' || body.state !== 'st-1') return json({ error: 'sign_in_expired' }, 400)
      connectors.push({ id: 'cn-' + (connectors.length + 1), name: calls.connect.name, url: calls.connect.url, enabled: true, status: 'ready', approval: 'ask', created_at: now })
      return json({ ok: true, name: calls.connect.name, tools: 9 })
    }
    if (p.endsWith('/functions/v1/ocade-app/plugin-remove')) {
      const { id } = JSON.parse(route.request().postData())
      connectors.splice(connectors.findIndex(x => x.id === id), 1)
      return json({ ok: true })
    }
    if (p.endsWith('/rest/v1/ocade_app_connectors')) {
      if (route.request().method() === 'DELETE') connectors.splice(0)
      if (route.request().method() === 'PATCH') Object.assign(connectors[0], JSON.parse(route.request().postData()))
      return json(route.request().method() === 'GET' ? connectors : null)
    }
    if (p.endsWith('/rest/v1/ocade_app_memory')) {
      const method = route.request().method()
      if (method === 'POST') memory.push({ id: 'm' + (memory.length + 1), ...JSON.parse(route.request().postData()), created_at: now })
      if (method === 'DELETE') memory.splice(0)
      return json(method === 'GET' ? memory : null, method === 'POST' ? 201 : 200)
    }
    if (p.endsWith('/rpc/ocade_my_staff')) return json(staff ? [{ role: 'primary_owner', permissions: [], second_factor: false }] : [])
    if (p.endsWith('/rest/v1/ocade_app_settings')) return json(site)
    if (p.endsWith('/rest/v1/ocade_app_notices')) return json(notices)
    if (p.endsWith('/rest/v1/ocade_app_accounts')) return json(fresh && !calls.terms ? {} : { terms_version: '2026-12-17', tour_done: !fresh })
    if (p.endsWith('/rpc/ocade_app_my_usage')) return json(usage)
    if (p.endsWith('/rpc/ocade_app_accept_terms')) { calls.terms++; return json(null) }
    if (p.endsWith('/rpc/ocade_app_tour_done')) { calls.tour++; return json(null) }
    if (p.endsWith('/rpc/ocade_app_steer')) { calls.steer = JSON.parse(route.request().postData()); return json(true) }
    if (p.endsWith('/rpc/ocade_app_answer_form')) {
      const body = JSON.parse(route.request().postData())
      calls.answers.push(body)
      const t = tasks.find(x => x.id === body.p_task)
      if (t) t.answers = body.p_answers
      return json(true)
    }
    if (p.endsWith('/functions/v1/ocade-app/enhance')) {
      const body = JSON.parse(route.request().postData())
      calls.enhance.push(body)
      return json({ text: 'Write a clear, friendly email to my landlord asking to fix the heating this week.' })
    }
    if (p.endsWith('/functions/v1/ocade-app/share')) {
      calls.share.push(JSON.parse(route.request().postData()))
      return json({ id: 'abcdefghijklmnopqrstuv' })
    }
    if (p.endsWith('/functions/v1/ocade-app/byok-status')) return json({ keys: calls.byok ? [calls.byok] : [], key: calls.byok || null, enabled: true })
    if (p.endsWith('/functions/v1/ocade-app/byok-test')) return json({ provider: 'openai', ok: true, status: 200, models: ['gpt-test-1', 'gpt-test-2'], message: 'Connected. 2 models available.' })
    if (p.endsWith('/functions/v1/ocade-app/byok-save')) {
      const sent = JSON.parse(route.request().postData())
      calls.byok = { id: 'key-1', enabled: true, provider: 'openai', last_four: 'abcd', model: 'gpt-test-1', status: 'Connected.', label: sent.label || null, expires_at: sent.expires_at ? sent.expires_at + 'T00:00:00Z' : null }
      return json({ provider: 'openai', ok: true, saved: true, models: [], message: 'Connected.' })
    }
    if (p.endsWith('/functions/v1/ocade-app/admin')) {
      const body = JSON.parse(route.request().postData())
      calls.admin.push(body)
      if (!staff) return json({ error: 'not_found' }, 404)
      const series = Array.from({ length: 30 }, (_, i) => ({ day: new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10), count: i % 5 }))
      return json({
        whoami: { role: 'primary_owner', permissions: ['customers.read', 'usage.read', 'usage.manage', 'grants.manage', 'accounts.manage', 'audit.read', 'staff.manage'], strong: true, owner: true },
        overview: { totals: { users: 19, new7: 3, active7: 7, pro: 2, banned: 0, devices: 4, revenue_cents: 4800, refunded_cents: 0, tasks30: 40, failed30: 2 },
          series: { signups: series, active: series, messages: series, tasks: series, revenue: series } },
        users: [{ id: 'u1', email: 'asha@example.com', created_at: now, last_sign_in_at: now, confirmed: true, provider: 'google', plan: 'free', plan_until: null, extra_chat: 0, extra_tasks: 0, banned: false, terms_at: now, role: null, devices: 1, used_chat: 14, used_task: 2 }],
        staff: { staff: [{ user_id: USER.id, role: 'primary_owner', email: USER.email, granted: [], denied: [], created_at: now }], invites: [] },
        keys: { keys: [], env: ['GEMINI_API_KEY_PRIMARY'] }, notices: [], payments: { payments: [], provider: null }, audit: []
      }[body.action] ?? { ok: true })
    }
    if (p.endsWith('/rpc/ocade_app_stop_all')) { const live = tasks.filter(t => t.status === 'running'); for (const t of live) t.status = 'cancelled'; calls.stopAll = (calls.stopAll || 0) + 1; return json(live.length) }
    if (p.endsWith('/rpc/ocade_app_session_ok')) return json(calls.sessionOk !== false)
    if (p.endsWith('/rpc/ocade_app_my_sessions')) return json(sessions)
    if (p.endsWith('/rpc/ocade_app_end_session')) { sessions.splice(sessions.findIndex(x => x.id === route.request().postDataJSON().p_session), 1); return json(true) }
    if (p.endsWith('/rpc/ocade_app_revoke_all')) { calls.revoked = true; devices.splice(0); return json(2) }
    if (p.endsWith('/rpc/ocade_app_my_data')) return json({ account: { email: USER.email }, devices: devices.map(d => d.name) })
    if (p.endsWith('/rest/v1/ocade_app_activity')) return calls.activityDown ? json({ message: 'down' }, 500) : json(calls.noActivity ? [] : [{ id: 2, device: 'Studio PC', kind: 'task_done', detail: 'Tidy my desk', created_at: now }, { id: 1, device: 'Studio PC', kind: 'device_connected', detail: 'windows', created_at: now }])
    if (p.endsWith('/rest/v1/ocade_app_rules')) {
      const method = route.request().method()
      if (method === 'POST') { const b = route.request().postDataJSON(); const old = rules.find(r => r.app === b.app); old ? Object.assign(old, b) : rules.push(b); return json(null, 201) }
      if (method === 'DELETE') { rules.splice(rules.findIndex(r => url.searchParams.get('app') === 'eq.' + r.app), 1); return json(null) }
      return json(rules)
    }
    if (p.endsWith('/rest/v1/ocade_app_chats')) {
      const method = route.request().method()
      if (method === 'POST') for (const row of route.request().postDataJSON()) { const old = chats.findIndex(x => x.id === row.id); old >= 0 ? (chats[old] = row) : chats.push(row) }
      if (method === 'DELETE') { const ids = url.searchParams.get('id'); chats.splice(0, Infinity, ...(ids ? chats.filter(x => !ids.includes(x.id)) : [])) }
      return json(method === 'GET' ? chats : null, method === 'POST' ? 201 : 200)
    }
    if (p.endsWith('/functions/v1/ocade-app/group')) {
      const b = route.request().postDataJSON()
      calls.group = b
      const made = b.devices.map((device_id, i) => ({ id: 'task-' + (tasks.length + i + 1), goal: i ? 'Write it in a file' : 'Read the address on the phone', device_id, status: 'running', created_at: now, log: [], result: null, usage: {} }))
      tasks.unshift(...made)
      return json({ group: 'g', tasks: made })
    }
    if (p.endsWith('/functions/v1/ocade-app/skill-share')) { calls.skill = route.request().postDataJSON(); return json({ id: 'abcdefghijklmnop12345678' }) }
    if (p.endsWith('/functions/v1/ocade-app/skill-get')) return route.request().postDataJSON().id === 'abcdefghijklmnop12345678'
      ? json({ created_at: now, skill: { name: 'Backup', params: [], steps: [{ name: 'write_file', args: {} }, { name: 'run_command', args: {} }] } }) : json({ error: 'not_found' }, 404)
    if (p.endsWith('/functions/v1/ocade-app/push-key')) return json({ key: calls.vapid ?? null })
    if (p.endsWith('/functions/v1/ocade-app/push-subscribe')) { calls.push = route.request().postDataJSON(); return json({ ok: true }) }
    if (p.endsWith('/functions/v1/ocade-app/crash')) { (calls.crash ||= []).push(route.request().postDataJSON()); return json({ ok: true }) }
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
        const action = /^do:(\w+)$/.exec(body.scope?.[0] || '')?.[1]
        if (action && action !== 'race') {
          (calls.actions ||= []).push([action, JSON.parse(body.goal), body.device_id])
          const t = { id: 'do-' + calls.actions.length, goal: body.goal, scope: body.scope, device_id: body.device_id, status: calls.actionFails ? 'failed' : 'done', result: calls.actionFails || ACTIONS[action](JSON.parse(body.goal)), log: [], created_at: now }
          tasks.push(t)
          return json(t, 201)
        }
        calls.sent = body
        const t = { id: 'task-' + (tasks.length + 1), goal: body.goal, usage: {}, permission: body.permission, scope: body.scope ?? null, team: body.team ?? false, device_id: body.device_id, status: 'running', created_at: now,
          form: /form/i.test(body.goal) ? { title: 'Visa application', fields: [{ name: 'full_name', label: 'Full name', type: 'text', required: true },
            { name: 'country', label: 'Country', type: 'select', options: ['India', 'Japan'] }, { name: 'dob', label: 'Date of birth', type: 'date' }] } : null, answers: null,
          log: body.team
            ? [{ action: 'plan', note: 'Supervisor · Split into 2 parts', ok: true }, { action: 'plan', note: 'Advisor · No conflicts', ok: true },
                { action: 'write_file', note: 'Worker 1 · Writing notes.txt', ok: true }, { action: 'click', note: 'Worker 2 · Clicking', ok: false }]
            : [{ action: 'launch_app', note: 'Opening Excel', ok: true, output: 'Opened Excel' }], result: null }
        tasks.unshift(t)
        return json(t, 201)
      }
      const one = /^eq\.(.+)$/.exec(url.searchParams.get('id') || '')
      if (one) return json(tasks.find(t => t.id === one[1]) || null)
      return json(tasks)
    }
    return json({})
  })
  return { tasks, devices, calls, memory, connectors, rules, sessions, chats, actions: ACTIONS }
}
