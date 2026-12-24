// The owner dashboard at #/admin: everything about running OCADE in one place. Every call goes to the ocade-app
// admin route, which checks the caller's role and permissions on the server; this page only hides what the
// server would refuse. Staff roles come from the existing staff system (Primary Owner, Backup Owner, Admin,
// Support, Billing, Operations, Read only) with per-person grants and denials, like a Discord server's roles.
import { load } from './loading.js'

const TABS = [
  ['overview', 'Overview', 'customers.read'],
  ['users', 'Users', 'customers.read'],
  ['roles', 'Roles and staff', 'customers.read'],
  ['features', 'Features', 'owner'],
  ['models', 'Models and keys', 'owner'],
  ['limits', 'Plans and limits', 'owner'],
  ['notices', 'Notifications', 'customers.read'],
  ['payments', 'Payments', 'usage.read'],
  ['audit', 'Audit log', 'audit.read']
]
const FLAGS = {
  online_chat: ['Online chat', 'Cloud AI chat for everyone.'],
  offline_chat: ['Offline chat', 'The on-device model. Off hides it everywhere.'],
  control: ['OCADE Control', 'Tasks on people\'s computers and phones.'],
  swarm: ['Swarm', 'Several agents on one task.'],
  web_search: ['Web search', 'Answers grounded in Google Search.'],
  voice: ['Voice', 'Voice input and voice conversation.'],
  attachments: ['Attachments', 'Files in chat.'],
  enhance: ['Prompt enhancer', 'The magic pen in the composer.'],
  share: ['Shared links', 'Public read-only links to chats.'],
  byok: ['Bring your own key', 'People may use their own provider keys.'],
  connectors: ['Connectors', 'MCP apps such as GitHub in chat.'],
  canvas: ['Canvas', 'Live previews of pages and code.'],
  signups: ['New sign-ups', 'Off: only existing accounts can sign in.'],
  maintenance: ['Maintenance mode', 'Pauses every online feature and shows a notice.']
}
const PERMISSIONS = ['customers.read', 'usage.read', 'usage.manage', 'grants.manage', 'accounts.manage', 'accounts.delete', 'devices.read',
  'devices.manage', 'tasks.read', 'sessions.manage', 'security.read', 'execution.manage', 'health.read', 'audit.read', 'cases.read', 'cases.manage', 'staff.manage']
const ROLES = [['backup_owner', 'Backup Owner'], ['admin', 'Admin'], ['support', 'Support'], ['billing', 'Billing'], ['operations', 'Operations'], ['read_only', 'Read only']]
const PROVIDERS = ['auto', 'gemini', 'openai', 'anthropic', 'xai', 'openrouter', 'groq', 'deepseek', 'mistral', 'custom']

const money = (cents, cur = 'USD') => new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).format(cents / 100)
const date = t => (t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—')


let known // who asks, for the next section of the dashboard; the server still checks every call
export async function ownerPage(root, ctx, tab) {
  tab ||= 'overview'
  const { el, say, ask } = ctx
  const call = (action, body = {}) => ctx.api('admin', { action, ...body })
  let me
  try {
    me = known?.id === ctx.state.account.id ? known.me : await call('whoami')
    known = { id: ctx.state.account.id, me }
  } catch (e) {
    if (![401, 403, 404].includes(e.status)) throw e // no connection: the page offers another try
    root.append(el('div', { className: 'page-in' }, el('p', { className: 'muted', textContent: 'This page is not available for your account.' })))
    return
  }
  const allowed = need => (need === 'owner' ? me.owner && me.strong : me.strong && me.permissions.includes(need))
  const tabs = TABS.filter(t => allowed(t[2]))
  if (!tabs.some(t => t[0] === tab)) tab = tabs[0]?.[0]
  const body = el('div', { className: 'owner-body' })
  const stamp = el('small', { className: 'muted', ariaLive: 'polite' })
  const nav = el('nav', { className: 'owner-tabs', ariaLabel: 'Dashboard sections' },
    ...tabs.map(([id, label]) => el('a', { href: '#/admin/' + id, textContent: label, ariaCurrent: id === tab ? 'page' : undefined })))
  root.append(el('div', { className: 'owner' },
    el('div', { className: 'owner-top' }, el('div', {}, el('h2', { textContent: 'OCADE control room' }),
      el('p', { className: 'muted', textContent: `Signed in as ${ctx.state.account.email} · ${me.role.replace('_', ' ')}` + (me.strong ? '' : ' · two-step verification needed for changes') })),
      el('div', { className: 'owner-live' }, stamp, el('button', { type: 'button', className: 'btn small', textContent: 'Refresh', onclick: () => draw() }))),
    nav, body))
  // The overview keeps itself current while it is on screen; other sections refresh on demand.
  const timer = setInterval(() => {
    if (!root.isConnected) return clearInterval(timer)
    if (tab === 'overview' && !document.hidden) draw()
  }, 60_000)
  if (!tab) return body.append(el('p', { className: 'muted', textContent: 'Your role has no dashboard sections yet.' }))
  const fail = e => say(e.message === 'second_factor_required' ? 'Turn on two-step verification and sign in again to make changes.'
    : e.message === 'forbidden' ? 'Your role does not allow this.' : 'That did not work: ' + e.message.replace(/_/g, ' '))
  const act = async (action, data, done) => {
    try {
      const out = await call(action, data)
      if (out?.ok === false) return say(out.message || 'Not saved.')
      say('Saved.')
      done ? done(out) : draw()
    } catch (e) { fail(e) }
  }
  // The shape shows only the first time: a refresh keeps what is on the page until the new numbers are here.
  let kids = []
  let again
  const put = (...nodes) => { kids = nodes }
  const draw = () => (again ? again() : load(body, {
    what: 'Reading the dashboard…', kind: tab === 'overview' ? 'stats' : 'rows', n: 5,
    get: async () => { await VIEWS[tab](); return Date.now() },
    draw: (at, redo) => {
      again = redo
      stamp.textContent = 'Updated ' + new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      return kids
    }
  }))
  const card = (title, ...kids) => el('section', { className: 'owner-card' }, title ? el('h3', { textContent: title }) : '', ...kids)
  const stat = (label, value, hint) => el('div', { className: 'stat' }, el('small', { textContent: label }), el('strong', { textContent: String(value) }), hint ? el('span', { className: 'muted', textContent: hint }) : '')
  /** A small bar chart of daily values: one hue, the latest day labelled, every bar titled for its exact value. */
  const chart = (title, series, format = v => v) => {
    const max = Math.max(1, ...series.map(p => p.count))
    const bars = el('div', { className: 'bars', role: 'img', ariaLabel: `${title}: ${series.map(p => `${p.day} ${format(p.count)}`).slice(-7).join(', ')}` },
      ...series.map(p => {
        const bar = el('i', { title: `${p.day}: ${format(p.count)}` })
        bar.style.height = Math.max(2, (p.count / max) * 100) + '%'
        return bar
      }))
    const total = series.reduce((s, p) => s + p.count, 0)
    return card(title, el('p', { className: 'chart-total', textContent: `${format(total)} in 30 days · today ${format(series.at(-1)?.count ?? 0)}` }), bars)
  }
  const field = (label, input) => el('label', { className: 'owner-field' }, el('span', { textContent: label }), input)
  const input = (props = {}) => el('input', props)
  const select = (options, value) => el('select', {}, ...options.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === value })))
  const reason = async what => ask({ title: what, text: 'Say why, in at least ten characters. It goes in the audit log.', input: 'Reason', ok: 'Confirm' })

  const VIEWS = {
    async overview() {
      const o = await call('overview')
      const t = o.totals
      put(
        el('div', { className: 'stats' }, stat('Users', t.users, `${t.new7} new this week`), stat('Active this week', t.active7), stat('Pro', t.pro),
          stat('Revenue', money(t.revenue_cents), t.refunded_cents ? money(t.refunded_cents) + ' refunded' : ''), stat('Connected devices', t.devices),
          stat('Tasks, 30 days', t.tasks30, `${t.failed30} failed`), stat('Banned', t.banned)),
        el('div', { className: 'charts' }, chart('Sign-ups', o.series.signups), chart('Active people', o.series.active), chart('Online messages', o.series.messages),
          chart('OCADE Control tasks', o.series.tasks), chart('Revenue', o.series.revenue, v => money(Math.round(v * 100)))))
    },

    async users() {
      const users = await call('users')
      const q = input({ type: 'search', placeholder: 'Search email or ID', ariaLabel: 'Search users' })
      const plan = select([['', 'All plans'], ['free', 'Free'], ['pro', 'Pro'], ['banned', 'Banned'], ['staff', 'Staff']], '')
      const sort = select([['new', 'Newest'], ['active', 'Last active'], ['usage', 'Most usage'], ['email', 'Email A to Z']], 'new')
      sort.ariaLabel = 'Sort users'
      const list = el('div', { className: 'user-list' })
      const order = {
        new: (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
        active: (a, b) => Date.parse(b.last_sign_in_at || 0) - Date.parse(a.last_sign_in_at || 0),
        usage: (a, b) => b.used_chat + b.used_task - a.used_chat - a.used_task,
        email: (a, b) => (a.email || '').localeCompare(b.email || '')
      }
      let rows = users
      const show = () => {
        const term = q.value.trim().toLowerCase()
        rows = users.filter(u => (!term || (u.email || '').toLowerCase().includes(term) || u.id.includes(term))
          && (!plan.value || (plan.value === 'banned' ? u.banned : plan.value === 'staff' ? u.role : u.plan === plan.value))).sort(order[sort.value])
        list.replaceChildren(el('p', { className: 'muted', textContent: `${rows.length} of ${users.length} people` }), ...rows.slice(0, 300).map(userRow))
      }
      const csv = () => {
        const cols = ['email', 'id', 'plan', 'plan_until', 'role', 'banned', 'used_chat', 'used_task', 'extra_chat', 'extra_tasks', 'created_at', 'last_sign_in_at']
        // A leading = + - @ would run as a formula in a spreadsheet: prefix those cells so they stay text.
        const cell = v => { const t = String(v ?? '').replace(/^[=+\-@]/, "'$&"); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
        const text = [cols.join(','), ...rows.map(u => cols.map(c => cell(u[c])).join(','))].join('\n')
        const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: `ocade-users-${new Date().toISOString().slice(0, 10)}.csv` })
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 1000)
      }
      q.oninput = plan.onchange = sort.onchange = show
      put(el('div', { className: 'owner-filters' }, q, plan, sort,
        el('button', { type: 'button', className: 'btn small', textContent: 'Export CSV', onclick: csv })), list)
      show()
    },

    async roles() {
      const [{ staff, invites }, defaults] = await Promise.all([call('staff'), ctx.sb.rpc('ocade_staff_role_defaults').then(r => r.data || [], () => [])])
      const email = input({ type: 'email', placeholder: 'person@example.com', ariaLabel: 'Email to grant a role' })
      const role = select(ROLES, 'support')
      put(
        card('Give someone a role', el('p', { className: 'muted', textContent: 'People with no account yet get an invitation that waits for their first sign-in. Nobody sees the dashboard without a role.' }),
          el('div', { className: 'owner-filters' }, email, role, el('button', { type: 'button', className: 'btn primary small', textContent: 'Grant role', onclick: async () => {
            const why = await reason('Grant ' + role.selectedOptions[0].textContent + ' to ' + email.value)
            if (!why) return
            const { error } = await ctx.sb.rpc('ocade_staff_grant', { p_email: email.value, p_role: role.value, p_reason: why })
            error ? say(error.message) : (say('Role granted.'), draw())
          } }))),
        card('Staff', ...staff.map(s => staffRow(s, defaults))),
        invites.length ? card('Waiting invitations', ...invites.map(i => el('div', { className: 'owner-row' }, el('span', { className: 'grow', textContent: `${i.email} · ${i.role}` }),
          el('small', { className: 'muted', textContent: 'expires ' + date(i.expires_at) })))) : '',
        card('What each role can do', ...defaults.map(d => el('div', { className: 'owner-row' }, el('strong', { textContent: d.role.replace('_', ' ') }), el('small', { className: 'muted grow', textContent: d.permissions.join(', ') })))))
    },

    async features() {
      const flags = { ...ctx.state.site.flags }
      put(card('Features for everyone', el('p', { className: 'muted', textContent: 'Changes apply at once in every open OCADE window, no refresh needed.' }),
        ...Object.entries(FLAGS).map(([key, [label, hint]]) => {
          const on = key === 'maintenance' ? flags[key] === true : flags[key] !== false
          const box = el('input', { type: 'checkbox', className: 'switch', checked: on, ariaLabel: label, onchange: () => act('flags-set', { flags: { [key]: box.checked } }, () => {}) })
          return el('div', { className: 'owner-row' }, el('div', { className: 'grow' }, el('strong', { textContent: label }), el('small', { className: 'muted', textContent: hint })), box)
        })))
    },

    async models() {
      const { keys, env } = await call('keys')
      const models = ctx.state.site.models || {}
      const def = input({ value: models.default || '', ariaLabel: 'Default model' })
      const choices = el('div', { className: 'stack' })
      const choiceRow = (c = {}) => {
        const row = el('div', { className: 'owner-filters' }, input({ value: c.id || '', placeholder: 'id', ariaLabel: 'Choice id' }), input({ value: c.label || '', placeholder: 'Label people see', ariaLabel: 'Choice label' }),
          input({ value: c.model || '', placeholder: 'Model, e.g. gemini-3.5-flash-lite', ariaLabel: 'Model' }), el('button', { type: 'button', className: 'btn small', textContent: 'Remove', onclick: () => row.remove() }))
        choices.append(row)
      }
      ;(models.choices || []).forEach(choiceRow)
      const provider = select(PROVIDERS.map(p => [p, p === 'auto' ? 'Detect from key' : p]), 'auto')
      const secret = input({ type: 'password', placeholder: 'API key', autocomplete: 'off', ariaLabel: 'API key' })
      const base = input({ placeholder: 'https://… (custom only)', ariaLabel: 'Base URL' })
      const model = el('select', { ariaLabel: 'Model for this key' }, el('option', { value: '', textContent: 'Test the key to list models' }))
      const result = el('p', { className: 'muted', role: 'status' })
      const expires = el('input', { type: 'date', ariaLabel: 'Key expires on (optional)', title: 'Expires on (optional)' })
      const payload = () => ({ provider: provider.value === 'auto' ? undefined : provider.value, key: secret.value, base_url: base.value || undefined, model: model.value || undefined, expires_at: expires.value || undefined })
      put(
        card('Models people can pick', field('Default model (used by “OCADE” and every task)', def), choices,
          el('div', { className: 'row' }, el('button', { type: 'button', className: 'btn small', textContent: 'Add choice', onclick: () => choiceRow() }),
            el('button', { type: 'button', className: 'btn small primary', textContent: 'Save models', onclick: () => act('models-set', {
              default: def.value, choices: [...choices.children].map(r => { const [i, l, m] = r.querySelectorAll('input'); return { id: i.value, label: l.value, model: m.value } })
            }, () => {}) }))),
        card('Add a provider key', el('p', { className: 'muted', textContent: 'Keys are tested, encrypted and rotated automatically; a refused or exhausted key hands over to the next. Any GEMINI_/OPENAI_/ANTHROPIC_/XAI_/GROQ_/OPENROUTER_ key secret in Supabase is picked up too.' }),
          el('div', { className: 'owner-filters' }, provider, secret, base, model, expires),
          el('div', { className: 'row' }, el('button', { type: 'button', className: 'btn small', textContent: 'Test connection', onclick: async () => {
            result.textContent = 'Testing…'
            try {
              const out = await call('key-test', payload())
              result.textContent = out.message || (out.ok ? 'Connected.' : 'Refused.')
              if (out.models?.length) model.replaceChildren(...out.models.map(m => el('option', { value: m, textContent: m })))
            } catch (e) { result.textContent = 'Test failed: ' + e.message }
          } }), el('button', { type: 'button', className: 'btn small primary', textContent: 'Save key', onclick: () => act('key-add', payload()) })), result),
        card('Site keys', ...(keys.length ? keys.map(k => el('div', { className: 'owner-row' },
          el('div', { className: 'grow' }, el('strong', { textContent: `${k.label || k.provider} ····${k.last_four}` }), el('small', { className: 'muted', textContent: `${k.provider} · ${k.model || 'default model'} · ${k.status || ''} · checked ${date(k.checked_at)}` + (k.expires_at ? (Date.parse(k.expires_at) < Date.now() ? ' · expired' : ' · expires ' + date(k.expires_at)) : '') })),
          el('input', { type: 'date', value: k.expires_at ? k.expires_at.slice(0, 10) : '', ariaLabel: 'Expires on', onchange: e => act('key-update', { id: k.id, expires_at: e.target.value || null }, () => {}) }),
          el('input', { type: 'checkbox', className: 'switch', checked: k.enabled, ariaLabel: 'Use this key', onchange: e => act('key-update', { id: k.id, enabled: e.target.checked }, () => {}) }),
          el('button', { type: 'button', className: 'btn small danger', textContent: 'Remove', onclick: async () => (await ask({ title: 'Remove this key?', ok: 'Remove', danger: true })) && act('key-update', { id: k.id, remove: true }) })))
          : [el('p', { className: 'muted', textContent: 'No keys added here yet.' })]),
          env.length ? el('p', { className: 'muted', textContent: 'From Supabase secrets: ' + env.join(', ') }) : ''))
    },

    async limits() {
      const l = ctx.state.site.limits || { window_minutes: 388, free: { chat: 28, task: 10 }, pro: { chat: 100, task: 100 } }
      const n = (v, label) => input({ type: 'number', min: 0, value: v, ariaLabel: label })
      const w = n(l.window_minutes, 'Window in minutes'), fc = n(l.free.chat, 'Free chats'), ft = n(l.free.task, 'Free tasks'), pc = n(l.pro.chat, 'Pro chats'), pt = n(l.pro.task, 'Pro tasks')
      put(card('Usage per window', el('p', { className: 'muted', textContent: 'Each window refills every set number of minutes (388 = 6 h 28 min). People see their use as a percentage. Offline chat is never limited.' }),
        field('Window length (minutes)', w), el('h4', { textContent: 'Free' }), field('Online chat messages', fc), field('OCADE Control tasks', ft),
        el('h4', { textContent: 'Pro (weekly plan)' }), field('Online chat messages', pc), field('OCADE Control tasks', pt),
        el('button', { type: 'button', className: 'btn primary', textContent: 'Save limits', onclick: () => act('limits-set', {
          window_minutes: w.value, free: { chat: fc.value, task: ft.value }, pro: { chat: pc.value, task: pt.value } }, () => {}) })))
    },

    async notices() {
      const list = await call('notices')
      const title = input({ placeholder: 'Title', maxLength: 120, ariaLabel: 'Notification title' })
      const text = el('textarea', { rows: 3, placeholder: 'Message', maxLength: 2000, ariaLabel: 'Notification message' })
      const level = select([['info', 'Info'], ['update', 'Update'], ['warning', 'Warning']], 'info')
      const hours = input({ type: 'number', min: 0, value: 72, ariaLabel: 'Hours to show' })
      put(card('Send a notification to everyone', field('Title', title), field('Message', text), el('div', { className: 'owner-filters' }, level, field('Show for hours (0 = always)', hours)),
        el('button', { type: 'button', className: 'btn primary', textContent: 'Send now', onclick: () => act('notice-add', { title: title.value, body: text.value, level: level.value, hours: Number(hours.value) }) })),
      card('Sent', ...(list.length ? list.map(nt => el('div', { className: 'owner-row' }, el('div', { className: 'grow' }, el('strong', { textContent: nt.title }), el('small', { className: 'muted', textContent: `${nt.level} · ${date(nt.created_at)}${nt.expires_at ? ' · until ' + date(nt.expires_at) : ''}` })),
        el('button', { type: 'button', className: 'btn small', textContent: 'Remove', onclick: () => act('notice-remove', { id: nt.id }) }))) : [el('p', { className: 'muted', textContent: 'Nothing sent yet.' })])))
    },

    async payments() {
      const { payments, provider } = await call('payments')
      const email = input({ type: 'email', placeholder: 'customer@example.com', ariaLabel: 'Customer email' })
      const amount = input({ type: 'number', min: 0, step: '0.01', placeholder: 'Amount', ariaLabel: 'Amount' })
      const currency = select([['USD', 'USD'], ['INR', 'INR'], ['EUR', 'EUR'], ['GBP', 'GBP']], 'USD')
      const days = input({ type: 'number', min: 1, value: 7, ariaLabel: 'Pro days' })
      const total = payments.filter(p => p.status === 'paid').reduce((s, p) => s + p.amount_cents, 0)
      put(
        provider ? '' : el('p', { className: 'banner', textContent: 'No payment provider is connected yet, so OCADE takes no card payments. Record payments you received here; refunds of those are made where you were paid, then marked here. Add a STRIPE_SECRET_KEY secret to connect Stripe.' }),
        el('div', { className: 'stats' }, stat('Received', money(total)), stat('Payments', payments.filter(p => p.status === 'paid').length), stat('Refunded', payments.filter(p => p.status === 'refunded').length)),
        card('Record a payment (grants Pro)', el('div', { className: 'owner-filters' }, email, amount, currency, field('Pro days', days)),
          el('button', { type: 'button', className: 'btn primary small', textContent: 'Record and grant Pro', onclick: () => act('payment-add', { email: email.value, amount: amount.value, currency: currency.value, plan: 'pro', days: days.value }) })),
        card('Payments', ...(payments.length ? payments.map(p => el('div', { className: 'owner-row' }, el('div', { className: 'grow' }, el('strong', { textContent: `${money(p.amount_cents, p.currency)} · ${p.email || p.user_id || 'unknown'}` }),
          el('small', { className: 'muted', textContent: `${p.status} · ${p.provider} · ${date(p.created_at)}${p.refunded_at ? ' · refunded ' + date(p.refunded_at) : ''}` })),
          p.status === 'paid' ? el('button', { type: 'button', className: 'btn small danger', textContent: 'Refund', onclick: async () => (await ask({ title: `Refund ${money(p.amount_cents, p.currency)}?`, text: 'This marks the payment refunded and ends the Pro plan it bought.', ok: 'Refund', danger: true })) && act('payment-refund', { id: p.id }) }) : ''))
          : [el('p', { className: 'muted', textContent: 'No payments yet.' })])))
    },

    async audit() {
      const rows = await call('audit')
      put(card('Every change, newest first', ...rows.slice(0, 300).map(a => el('div', { className: 'owner-row' },
        el('div', { className: 'grow' }, el('strong', { textContent: a.action.replace(/_/g, ' ') }), el('small', { className: 'muted', textContent: `${a.actor || 'system'}${a.target ? ' → ' + a.target : ''} · ${date(a.at)}` })),
        el('code', { className: 'muted', textContent: JSON.stringify(a.detail || {}).slice(0, 120) })))))
    }
  }

  function userRow(u) {
    const pct = (used, kind) => {
      const limits = ctx.state.site.limits?.[u.plan]
      const limit = (limits?.[kind] ?? 0) + (kind === 'chat' ? u.extra_chat : u.extra_tasks)
      return limit ? Math.round((used / limit) * 100) + '%' : '—'
    }
    const real = u.confirmed && u.last_sign_in_at
    const planSel = select([['free', 'Free'], ['pro', 'Pro']], u.plan)
    const until = input({ type: 'date', value: u.plan_until ? u.plan_until.slice(0, 10) : '', ariaLabel: 'Pro until' })
    const chat = input({ type: 'number', min: 0, value: u.extra_chat, ariaLabel: 'Bonus chats per window' })
    const tasks = input({ type: 'number', min: 0, value: u.extra_tasks, ariaLabel: 'Bonus tasks per window' })
    return el('details', { className: 'owner-user' },
      el('summary', {}, el('span', { className: 'grow' }, el('strong', { textContent: u.email || u.id }),
        el('small', { className: 'muted', textContent: ` ${u.plan === 'pro' ? 'Pro' : 'Free'}${u.role ? ' · ' + u.role.replace('_', ' ') : ''}${u.banned ? ' · banned' : ''}` })),
      el('span', { className: 'pill ' + (real ? 'ok' : ''), textContent: real ? 'Verified' : u.confirmed ? 'Never signed in' : 'Unconfirmed' })),
      el('div', { className: 'owner-grid' },
        el('span', { textContent: 'Created ' + date(u.created_at) }), el('span', { textContent: 'Last sign-in ' + date(u.last_sign_in_at) }),
        el('span', { textContent: 'Sign-in with ' + u.provider }), el('span', { textContent: `${u.devices} device(s)` }),
        el('span', { textContent: `Chat this window ${u.used_chat} (${pct(u.used_chat, 'chat')})` }), el('span', { textContent: `Tasks this window ${u.used_task} (${pct(u.used_task, 'task')})` }),
        el('span', { textContent: 'Terms accepted ' + date(u.terms_at) }), el('code', { textContent: u.id })),
      el('div', { className: 'owner-filters' }, field('Plan', planSel), field('Pro until (empty = no end)', until), field('Bonus chats / window', chat), field('Bonus tasks / window', tasks),
        el('button', { type: 'button', className: 'btn small primary', textContent: 'Save', onclick: () => act('user-set', { id: u.id, plan: planSel.value, plan_until: until.value || null, extra_chat: chat.value, extra_tasks: tasks.value }) })),
      el('div', { className: 'row' },
        el('button', { type: 'button', className: 'btn small', textContent: 'Reset usage now', onclick: () => act('user-reset-usage', { id: u.id }) }),
        el('button', { type: 'button', className: 'btn small', textContent: u.banned ? 'Unban' : 'Ban', onclick: () => act('user-set', { id: u.id, banned: !u.banned }) }),
        el('button', { type: 'button', className: 'btn small danger', textContent: 'Delete account', onclick: async () => {
          const typed = await ask({ title: 'Delete ' + (u.email || u.id) + '?', text: 'This permanently deletes the account and everything it owns. Type the email to confirm.', input: 'Email', ok: 'Delete', danger: true })
          if (typed && typed.toLowerCase() === (u.email || '').toLowerCase()) act('user-delete', { id: u.id, email: u.email })
          else if (typed) say('The email did not match.')
        } })))
  }

  function staffRow(s, defaults) {
    const base = defaults.find(d => d.role === s.role)?.permissions || []
    const boxes = PERMISSIONS.map(p => {
      const has = (base.includes(p) || (s.granted || []).includes(p)) && !(s.denied || []).includes(p)
      return el('label', { className: 'perm' }, el('input', { type: 'checkbox', checked: has, value: p, disabled: s.role === 'primary_owner' }), el('span', { textContent: p }))
    })
    return el('details', { className: 'owner-user' },
      el('summary', {}, el('span', { className: 'grow' }, el('strong', { textContent: s.email || s.user_id }), el('small', { className: 'muted', textContent: ' ' + s.role.replace('_', ' ') })),
        el('small', { className: 'muted', textContent: 'since ' + date(s.created_at) })),
      s.role === 'primary_owner' ? el('p', { className: 'muted', textContent: 'The Primary Owner holds every permission. Hand ownership over below to change it.' }) : el('div', { className: 'perms' }, ...boxes),
      el('div', { className: 'row' },
        s.role !== 'primary_owner' ? el('button', { type: 'button', className: 'btn small primary', textContent: 'Save permissions', onclick: async () => {
          const want = boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => i.value)
          const why = await reason('Change permissions for ' + s.email)
          if (!why) return
          const { error } = await ctx.sb.rpc('ocade_staff_set_permissions', { p_user: s.user_id, p_granted: want.filter(p => !base.includes(p)), p_denied: base.filter(p => !want.includes(p)), p_reason: why })
          error ? say(error.message) : (say('Permissions saved.'), draw())
        } }) : '',
        s.role !== 'primary_owner' ? el('button', { type: 'button', className: 'btn small danger', textContent: 'Remove role', onclick: async () => {
          const why = await reason('Remove ' + s.email + "'s role")
          if (!why) return
          const { error } = await ctx.sb.rpc('ocade_staff_revoke', { p_user: s.user_id, p_reason: why })
          error ? say(error.message) : (say('Role removed.'), draw())
        } }) : '',
        me.role === 'primary_owner' && s.role !== 'primary_owner' ? el('button', { type: 'button', className: 'btn small', textContent: 'Make Primary Owner', onclick: async () => {
          const why = await reason('Hand ownership to ' + s.email + '? You can stay on as Backup Owner.')
          if (!why) return
          const { error } = await ctx.sb.rpc('ocade_staff_transfer_ownership', { p_to: s.user_id, p_reason: why, p_stay_owner: true })
          error ? say(error.message) : (say('Ownership handed over.'), location.reload())
        } }) : ''))
  }

  await draw()
}
