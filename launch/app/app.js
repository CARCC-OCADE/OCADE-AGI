// ocade.in/app: online chat, offline chat, computers and phones, chosen per device (phone or PC).
// Uses supabase-js's default session storage, so a sign-in on any ocade.in page carries over.
import { createClient } from '@supabase/supabase-js'
import { detectDevice, setViewOverride, MENUS, MOBILE_PLATFORMS } from './detect.js'
import * as offline from './offline.js'

const BASE = 'https://sazhgaisyhkdbrooycdv.supabase.co'
const KEY = document.body.dataset.key
const sb = createClient(BASE, KEY, { auth: { flowType: 'pkce', detectSessionInUrl: false } })
const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...kids.filter(k => k !== ''))
  return node
}
const say = text => {
  $('#notice').textContent = text
  if (text) setTimeout(() => $('#notice').textContent === text && ($('#notice').textContent = ''), 6000)
}
const device = detectDevice()
document.body.dataset.device = device
let session = null
let account = null // { id, email }: the signed-in or last offline account
let devices = []
let current = MENUS[device][0]
const chatLog = []

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})

async function api(route, body) {
  const r = await fetch(`${BASE}/functions/v1/ocade-app/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + session.access_token },
    body: JSON.stringify(body)
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(data.error || 'error'), { status: r.status })
  return data
}

// ---------- accounts known on this device (for offline use) ----------
const knownAccounts = () => JSON.parse(localStorage.getItem('ocade.accounts') || '[]')
function remember(user) {
  const list = knownAccounts().filter(a => a.id !== user.id)
  list.unshift({ id: user.id, email: user.email || 'Account' })
  localStorage.setItem('ocade.accounts', JSON.stringify(list.slice(0, 10)))
}
function forget(id) {
  localStorage.setItem('ocade.accounts', JSON.stringify(knownAccounts().filter(a => a.id !== id)))
  localStorage.removeItem('ocade.offline.chat.' + id)
}

// ---------- tabs, device menus and the internet gate ----------
const online = () => navigator.onLine
function show(tab) {
  if (!MENUS[device].includes(tab)) tab = 'offline'
  current = tab
  $$('[data-tab]').forEach(t => t.setAttribute('aria-selected', String(t.dataset.tab === tab)))
  $$('.panel').forEach(p => (p.hidden = p.id !== tab))
  $('#net-gate').hidden = online() || !$('#' + tab).hasAttribute('data-online')
  if (tab === 'offline') refreshOffline()
  if (tab === 'settings') renderSettings()
}
function applyNetwork() {
  document.body.classList.toggle('is-offline', !online())
  $('#net').textContent = online() ? '' : 'No internet connection'
  // With no internet only offline chat works, so it comes forward.
  if (!online() && $('#' + current).hasAttribute('data-online')) show('offline')
  else show(current)
}
for (const tab of $$('[data-tab]')) {
  tab.hidden = !MENUS[device].includes(tab.dataset.tab)
  tab.onclick = () => show(tab.dataset.tab)
}
$$('[data-goto]').forEach(b => (b.onclick = () => show(b.dataset.goto)))
addEventListener('online', applyNetwork)
addEventListener('offline', applyNetwork)

// ---------- sign-in ----------
function showLogin() {
  $('#app').hidden = true
  $('#login').hidden = false
  $('#login-offline').hidden = online()
}
$('#google').onclick = async () => {
  if (!online()) return say('Connect to the internet to sign in.')
  document.cookie = 'ocade_next=app; path=/; max-age=600; samesite=lax; secure'
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/auth/callback' } })
  if (error) say('Google sign-in could not start. Try again.')
}
$('#email-form').onsubmit = async e => {
  e.preventDefault()
  const email = $('#email').value.trim()
  $('#send-code').disabled = true
  await fetch(`${BASE}/functions/v1/ocade-app/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: KEY },
    body: JSON.stringify({ email })
  }).catch(() => null)
  const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } })
  $('#send-code').disabled = false
  if (error) return say(error.status === 429 ? 'Too many codes requested. Wait a minute.' : 'Could not send a code.')
  $('#code-form').hidden = false
  $('#code').focus()
  say('Check your inbox for the sign-in code.')
}
$('#code-form').onsubmit = async e => {
  e.preventDefault()
  const token = $('#code').value.replace(/\D/g, '')
  const { error } = await sb.auth.verifyOtp({ email: $('#email').value.trim(), token, type: 'email' })
  if (error) say('That code did not match or has expired.')
}

// ---------- online chat ----------
function bubble(thread, role, text) {
  const body = el('p', { textContent: text })
  const node = el('article', { className: 'msg ' + role }, body)
  if (role === 'assistant')
    node.append(el('button', { className: 'btn small ghost', textContent: 'Copy', onclick: () => navigator.clipboard.writeText(body.textContent).then(() => say('Copied')) }))
  thread.append(node)
  node.scrollIntoView({ block: 'end', behavior: 'smooth' })
  return body
}
$('#chat-form').onsubmit = async e => {
  e.preventDefault()
  const text = $('#prompt').value.trim()
  if (!text) return
  if (!online()) return show('chat')
  $('#prompt').value = ''
  chatLog.push({ role: 'user', text })
  const mine = bubble($('#messages'), 'user', text)
  const wait = bubble($('#messages'), 'assistant pending', 'Thinking…')
  try {
    const { text: answer } = await api('chat', { messages: chatLog.slice(-30) })
    chatLog.push({ role: 'assistant', text: answer })
    wait.parentElement.remove()
    bubble($('#messages'), 'assistant', answer || '(no answer)')
  } catch (err) {
    wait.parentElement.remove()
    mine.parentElement.remove()
    chatLog.pop()
    $('#prompt').value ||= text // keep the question so it can be sent again
    say(err.status === 429 ? 'Daily limit reached. Try offline chat, it has no limit.' : !online() || err instanceof TypeError ? 'No internet connection. Offline chat still works.' : 'OCADE could not answer just now.')
  }
}
const enterSends = (area, form) =>
  (area.onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      form.requestSubmit()
    }
  })
enterSends($('#prompt'), $('#chat-form'))
$('#new-chat').onclick = () => {
  chatLog.length = 0
  $('#messages').replaceChildren()
}

// ---------- offline chat ----------
let offlineLog = []
let offlineImage = null
let installing = false
const offlineKey = () => 'ocade.offline.chat.' + (account?.id || 'guest')
function loadOfflineLog() {
  offlineLog = JSON.parse(localStorage.getItem(offlineKey()) || '[]')
  $('#offline-thread').replaceChildren()
  for (const m of offlineLog) bubble($('#offline-thread'), m.role, m.text)
}
async function refreshOffline() {
  const ready = await offline.isReady()
  $('#offline-badge').textContent = ready ? 'Ready · works without internet' : installing ? 'Setting up…' : 'Not set up'
  $('#offline-badge').classList.toggle('ok', ready)
  $('#offline-setup').hidden = ready
  $('#offline-form').hidden = !ready
  $('#offline-install').disabled = installing || !online() || !session
  $('#offline-install').textContent = online() ? 'Set up offline mode' : 'No internet connection'
  return ready
}
async function setupOffline() {
  if (installing) return
  if (!online()) return say('No internet connection. Connect once to set up offline mode.')
  if (!session) return say('Sign in to set up offline mode.')
  installing = true
  show('offline')
  const bar = $('#offline-progress')
  bar.hidden = false
  try {
    const { data } = await sb.auth.getSession()
    await offline.install(data.session.access_token, (fraction, bytes) => {
      bar.firstElementChild.style.width = Math.round(fraction * 100) + '%'
      bar.lastElementChild.textContent = `${Math.round(fraction * 100)}% · ${(bytes / 1e6).toFixed(0)} MB`
    })
    bar.lastElementChild.textContent = 'Preparing the offline engine…'
    await offline.engine()
    say('Offline mode is ready. OCADE now works without internet.')
  } catch (error) {
    // Safari refuses on-device storage in private windows with an UnknownError.
    const blocked = error.name === 'UnknownError' || /unknown transient reason/i.test(error.message)
    say(blocked
      ? 'Offline setup stopped: this browser window cannot store files on this device. Private windows cannot keep offline mode; open ocade.in in a normal window.'
      : !online()
        ? 'Offline setup stopped: No internet connection. Set it up again when you are back online; it continues where it stopped.'
        : 'Offline setup stopped: ' + error.message + ' Try again to continue where it stopped.')
  } finally {
    installing = false
    bar.hidden = true
    refreshOffline()
  }
}
$('#offline-install').onclick = setupOffline
$('#offline-image').onchange = () => {
  const file = $('#offline-image').files[0]
  offlineImage = file || null
  $('#offline-image-name').hidden = !file
  $('#offline-image-name').textContent = file ? '🖼 ' + file.name : ''
}
$('#offline-form').onsubmit = async e => {
  e.preventDefault()
  const text = $('#offline-prompt').value.trim() || (offlineImage ? 'Describe this image.' : '')
  if (!text) return
  const image = offlineImage ? await offlineImage.arrayBuffer() : null
  $('#offline-prompt').value = ''
  $('#offline-image').value = ''
  $('#offline-image').onchange()
  const shown = image ? '🖼 ' + text : text
  offlineLog.push({ role: 'user', text: shown })
  bubble($('#offline-thread'), 'user', shown)
  const out = bubble($('#offline-thread'), 'assistant pending', 'Thinking on this device…')
  try {
    const history = offlineLog.slice(-12).map(m => ({ role: m.role, text: m.text.replace(/^🖼 /, '') }))
    const answer = await offline.ask(history, image, t => (out.textContent = t))
    out.parentElement.classList.remove('pending')
    out.textContent = answer || '(no answer)'
    offlineLog.push({ role: 'assistant', text: answer })
    localStorage.setItem(offlineKey(), JSON.stringify(offlineLog.slice(-60)))
  } catch (error) {
    out.parentElement.remove()
    offlineLog.pop()
    say('Offline chat failed: ' + error.message)
  }
}
enterSends($('#offline-prompt'), $('#offline-form'))

// ---------- computers and phones ----------
const isPhone = d => MOBILE_PLATFORMS.has(String(d.platform).toLowerCase())
const isOnline = d => d.last_seen && Date.now() - new Date(d.last_seen) < 20000
async function loadDevices() {
  const { data } = await sb.from('ocade_app_devices').select('id,name,platform,last_seen,revoked_at').is('revoked_at', null).order('created_at')
  devices = data || []
  for (const list of $$('[data-devices]')) {
    const phones = list.dataset.devices === 'phone'
    const mine = devices.filter(d => isPhone(d) === phones)
    list.replaceChildren(
      ...mine.map(d =>
        el('li', {},
          el('span', { className: 'dot ' + (isOnline(d) ? 'on' : 'off') }),
          el('strong', { textContent: d.name }),
          el('small', { textContent: ` ${d.platform} · ${isOnline(d) ? 'online' : 'offline'}` }),
          el('button', { className: 'btn small ghost', textContent: 'Remove', onclick: async () => {
            if (!confirm(`Remove ${d.name}? It will stop receiving tasks.`)) return
            await sb.from('ocade_app_devices').delete().eq('id', d.id)
            loadDevices()
          } }))
      )
    )
    if (!mine.length) list.append(el('li', { className: 'muted', textContent: phones ? 'No phone connected yet.' : 'No computer paired yet.' }))
  }
  for (const form of $$('.task-form')) {
    const mine = devices.filter(d => isPhone(d) === (form.dataset.kind === 'phone'))
    const select = form.querySelector('select')
    const keep = select.value
    select.replaceChildren(...mine.map(d => el('option', { value: d.id, textContent: `${d.name} (${isOnline(d) ? 'online' : 'offline'})` })))
    if (mine.some(d => d.id === keep)) select.value = keep
    form.querySelector('button').disabled = !mine.length
  }
}
for (const button of $$('[data-pair]'))
  button.onclick = async () => {
    const { data, error } = await sb.rpc('ocade_app_pairing_code')
    if (error) return say('Could not create a pairing code.')
    $('#pair-code').textContent = data
    $('#pair-dialog').showModal()
  }

const STATUS = { queued: 'Waiting', running: 'Working', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' }
async function loadTasks() {
  const { data } = await sb.from('ocade_app_tasks').select('id,goal,status,log,result,created_at,device_id').order('created_at', { ascending: false }).limit(30)
  const byId = Object.fromEntries(devices.map(d => [d.id, d]))
  for (const list of $$('[data-tasks]')) {
    const phones = list.dataset.tasks === 'phone'
    const mine = (data || []).filter(t => byId[t.device_id] && isPhone(byId[t.device_id]) === phones)
    list.replaceChildren(
      ...mine.map(t =>
        el('li', { className: 'task ' + t.status },
          el('div', { className: 'row' }, el('strong', { textContent: t.goal.slice(0, 140) }), el('span', { className: 'badge ' + t.status, textContent: STATUS[t.status] })),
          t.result ? el('p', { textContent: t.result }) : '',
          t.log.length ? el('details', {}, el('summary', { textContent: `${t.log.length} steps` }),
            el('ol', {}, ...t.log.map(s => el('li', { textContent: `${s.action}: ${s.ok ? '' : 'error - '}${s.output}` })))) : '',
          ['queued', 'running'].includes(t.status)
            ? el('button', { className: 'btn small danger', textContent: 'Stop', onclick: async () => { await sb.rpc('ocade_app_cancel_task', { p_task: t.id }); loadTasks() } })
            : '')
      )
    )
    if (!mine.length) list.append(el('li', { className: 'muted', textContent: 'No tasks yet.' }))
  }
}
for (const form of $$('.task-form'))
  form.onsubmit = async e => {
    e.preventDefault()
    const area = form.querySelector('textarea')
    const target = form.querySelector('select').value
    const goal = area.value.trim()
    if (!goal || !target) return
    const { error } = await sb.from('ocade_app_tasks').insert({ goal, device_id: target, user_id: session.user.id })
    if (error) return say('Could not send the task.')
    area.value = ''
    say('Task sent. It starts in a few seconds.')
    loadTasks()
  }

// ---------- settings ----------
async function renderSettings() {
  const ready = await offline.isReady()
  const reason = ready ? '' : await offline.unsupportedReason()
  $('#settings-offline').textContent = ready
    ? 'Installed in this browser and shared by every OCADE account here. Works without internet.'
    : reason || (online() ? 'Not installed. Set it up once to chat without internet.' : 'No internet connection. Connect once to set up offline mode.')
  $('#settings-install').hidden = ready
  $('#settings-install').disabled = !online() || !session || Boolean(reason)
  $('#settings-remove').hidden = !ready
  const view = localStorage.getItem('ocade.view') || 'auto'
  $$('[name=view]').forEach(r => (r.checked = r.value === view))
  $('#accounts').replaceChildren(
    ...knownAccounts().map(a =>
      el('li', {}, el('strong', { textContent: a.email }), a.id === account?.id ? el('small', { textContent: ' · in use' }) : '',
        a.id === account?.id || session ? '' : el('button', { className: 'btn small ghost', textContent: 'Use offline', onclick: () => useAccount(a) }),
        el('button', { className: 'btn small ghost', textContent: 'Forget', onclick: () => { forget(a.id); renderSettings() } })))
  )
}
$('#settings-install').onclick = setupOffline
$('#settings-remove').onclick = async () => {
  if (!confirm('Remove the offline model from this browser? Offline chat will need a new download.')) return
  await offline.remove()
  sessionStorage.setItem('ocade.setupAsked', '1') // they just chose to remove it: do not ask to set it up again right away
  say('Offline model removed.')
  renderSettings()
}
$$('[name=view]').forEach(r => (r.onchange = () => {
  setViewOverride(r.value)
  location.reload()
}))
$('#sign-out').onclick = async () => {
  document.cookie = 'ocade_staff=; path=/admin; max-age=0; secure'
  await sb.auth.signOut().catch(() => {})
  location.href = '/'
}

// ---------- shell ----------
let timer
const RETURN_TO = { '/admin': '/admin', '/ocade-jarvis': '/ocade-jarvis' }
const next = RETURN_TO[new URLSearchParams(location.search).get('next')]
function useAccount(a) {
  account = a
  $('#who').textContent = a.email
  loadOfflineLog()
  if (current === 'settings') renderSettings()
}
function openShell() {
  $('#login').hidden = true
  $('#app').hidden = false
  applyNetwork()
}
/** Only staff and the owner get the dashboard link and the cookie the server checks before /admin exists for them. */
async function staffGate(s) {
  const { data } = await sb.rpc('ocade_my_staff').catch(() => ({}))
  const staff = Boolean(data?.length)
  document.cookie = staff
    ? `ocade_staff=${s.access_token}; path=/admin; max-age=3600; samesite=strict; secure`
    : 'ocade_staff=; path=/admin; max-age=0; secure'
  $('#staff-link').hidden = !staff
}
async function enter(s) {
  if (next) return staffGate(s).then(() => location.replace(next))
  staffGate(s)
  if (session?.user.id === s.user.id) return void (session = s) // a refreshed token, same account
  session = s
  remember(s.user)
  openShell()
  useAccount({ id: s.user.id, email: s.user.email || 'Signed in' })
  refreshOffline()
  loadDevices().then(loadTasks)
  clearInterval(timer)
  timer = setInterval(() => document.visibilityState === 'visible' && online() && loadDevices().then(loadTasks), 4000)
  // Offer offline mode once per sign-in; declining is fine, it stays available in Offline and Settings.
  if (online() && !sessionStorage.getItem('ocade.setupAsked') && !(await offline.isReady()) && !(await offline.unsupportedReason())) {
    sessionStorage.setItem('ocade.setupAsked', '1')
    $('#setup-dialog').showModal()
  }
}
$('#setup-dialog').onclose = () => $('#setup-dialog').returnValue === 'setup' && setupOffline()

/** No internet: the last account used here opens straight into offline chat, without the server. */
function enterOffline() {
  const [last] = knownAccounts()
  if (!last) return showLogin()
  openShell()
  useAccount(last)
  show('offline')
}

async function start() {
  if (!online()) return enterOffline()
  const params = new URLSearchParams(location.search)
  const code = params.get('code')
  const tokenHash = params.get('token_hash')
  if (code || tokenHash) {
    const { error } = code
      ? await sb.auth.exchangeCodeForSession(code)
      : await sb.auth.verifyOtp({ token_hash: tokenHash, type: params.get('type') === 'email' ? 'email' : 'magiclink' })
    history.replaceState(null, '', '/app')
    if (error) say('Sign-in did not complete. Please try again.')
  }
  const { data } = await sb.auth.getSession().catch(() => ({ data: {} }))
  if (data?.session) return enter(data.session)
  if (!online()) return enterOffline()
  showLogin()
}
sb.auth.onAuthStateChange((event, s) => {
  if (s && event === 'SIGNED_IN' && s.access_token !== session?.access_token) enter(s)
  else if (event === 'SIGNED_OUT' && online()) showLogin()
})
start()
