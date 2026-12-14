// ocade.in/app: sign-in (Google or email code), chat, paired computers and their tasks.
// Uses supabase-js's default session storage, so a sign-in on any ocade.in page carries over.
import { createClient } from '@supabase/supabase-js'

const BASE = 'https://sazhgaisyhkdbrooycdv.supabase.co'
const KEY = document.body.dataset.key
const sb = createClient(BASE, KEY, { auth: { flowType: 'pkce', detectSessionInUrl: false } })
const $ = s => document.querySelector(s)
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...kids)
  return node
}
const say = text => {
  $('#notice').textContent = text
  if (text) setTimeout(() => $('#notice').textContent === text && ($('#notice').textContent = ''), 6000)
}
let session = null
let devices = []
const chatLog = []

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

// ---------- sign-in ----------
function showLogin() {
  $('#app').hidden = true
  $('#login').hidden = false
}
$('#google').onclick = async () => {
  document.cookie = 'ocade_next=app; path=/; max-age=600; samesite=lax; secure'
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin + '/auth/callback' }
  })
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

// ---------- chat ----------
function bubble(role, text) {
  const copy = el('button', { className: 'ghost small', textContent: 'Copy', onclick: () => navigator.clipboard.writeText(text).then(() => say('Copied')) })
  const node = el('article', { className: 'msg ' + role }, el('p', { textContent: text }), role === 'assistant' ? copy : '')
  $('#messages').append(node)
  node.scrollIntoView({ block: 'end', behavior: 'smooth' })
  return node
}
$('#chat-form').onsubmit = async e => {
  e.preventDefault()
  const text = $('#prompt').value.trim()
  if (!text) return
  $('#prompt').value = ''
  chatLog.push({ role: 'user', text })
  bubble('user', text)
  const wait = bubble('assistant pending', 'Thinking…')
  try {
    const { text: answer } = await api('chat', { messages: chatLog.slice(-30) })
    chatLog.push({ role: 'assistant', text: answer })
    wait.remove()
    bubble('assistant', answer || '(no answer)')
  } catch (err) {
    wait.remove()
    chatLog.pop()
    say(err.status === 429 ? 'Daily limit reached. Try again tomorrow.' : 'OCADE could not answer just now.')
  }
}
$('#prompt').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    $('#chat-form').requestSubmit()
  }
}
$('#new-chat').onclick = () => {
  chatLog.length = 0
  $('#messages').replaceChildren()
}

// ---------- computers ----------
async function loadDevices() {
  const { data } = await sb.from('ocade_app_devices').select('id,name,platform,last_seen,revoked_at').is('revoked_at', null).order('created_at')
  devices = data || []
  const online = d => d.last_seen && Date.now() - new Date(d.last_seen) < 20000
  $('#devices').replaceChildren(
    ...devices.map(d =>
      el('li', {},
        el('span', { className: 'dot ' + (online(d) ? 'on' : 'off'), title: online(d) ? 'Online' : 'Offline' }),
        el('strong', { textContent: d.name }), el('small', { textContent: ` ${d.platform} · ${online(d) ? 'online' : 'offline'}` }),
        el('button', { className: 'ghost small', textContent: 'Remove', onclick: async () => {
          if (!confirm(`Remove ${d.name}? It will stop receiving tasks.`)) return
          await sb.from('ocade_app_devices').delete().eq('id', d.id)
          loadDevices()
        } }))
    )
  )
  if (!devices.length) $('#devices').append(el('li', { className: 'muted', textContent: 'No computer paired yet.' }))
  $('#device').replaceChildren(...devices.map(d => el('option', { value: d.id, textContent: `${d.name} (${online(d) ? 'online' : 'offline'})` })))
  $('#task-form button').disabled = !devices.length
}
$('#pair').onclick = async () => {
  const { data, error } = await sb.rpc('ocade_app_pairing_code')
  if (error) return say('Could not create a pairing code.')
  $('#pair-code').textContent = data
  $('#pair-box').hidden = false
}

// ---------- tasks ----------
const STATUS = { queued: 'Waiting for the computer', running: 'Working', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' }
async function loadTasks() {
  const { data } = await sb.from('ocade_app_tasks').select('id,goal,status,log,result,created_at').order('created_at', { ascending: false }).limit(20)
  $('#tasks').replaceChildren(
    ...(data || []).map(t =>
      el('li', { className: 'task ' + t.status },
        el('div', { className: 'row' }, el('strong', { textContent: t.goal.slice(0, 140) }), el('span', { className: 'badge', textContent: STATUS[t.status] })),
        t.result ? el('p', { textContent: t.result }) : '',
        t.log.length ? el('details', {}, el('summary', { textContent: `${t.log.length} steps` }),
          el('ol', {}, ...t.log.map(s => el('li', { textContent: `${s.action}: ${s.ok ? '' : 'error - '}${s.output}` })))) : '',
        ['queued', 'running'].includes(t.status)
          ? el('button', { className: 'ghost small', textContent: 'Cancel', onclick: async () => { await sb.rpc('ocade_app_cancel_task', { p_task: t.id }); loadTasks() } })
          : '')
    )
  )
  if (!data?.length) $('#tasks').append(el('li', { className: 'muted', textContent: 'No tasks yet.' }))
}
$('#task-form').onsubmit = async e => {
  e.preventDefault()
  const goal = $('#goal').value.trim()
  if (!goal || !$('#device').value) return
  const { error } = await sb.from('ocade_app_tasks').insert({ goal, device_id: $('#device').value, user_id: session.user.id })
  if (error) return say('Could not send the task.')
  $('#goal').value = ''
  say('Task sent. Your computer will pick it up in a few seconds.')
  loadTasks()
}

// ---------- shell ----------
for (const tab of document.querySelectorAll('[data-tab]')) {
  tab.onclick = () => {
    document.querySelectorAll('[data-tab]').forEach(t => t.setAttribute('aria-selected', String(t === tab)))
    document.querySelectorAll('.panel').forEach(p => (p.hidden = p.id !== tab.dataset.tab))
  }
}
$('#sign-out').onclick = async () => {
  await sb.auth.signOut()
  location.href = '/'
}
let timer
// Only known same-site pages may be returned to after sign-in.
const RETURN_TO = { '/admin': '/admin', '/ocade-jarvis': '/ocade-jarvis' }
const next = RETURN_TO[new URLSearchParams(location.search).get('next')]
function enter(s) {
  if (next) return location.replace(next)
  session = s
  $('#login').hidden = true
  $('#app').hidden = false
  $('#who').textContent = s.user.email || 'Signed in'
  loadDevices()
  loadTasks()
  clearInterval(timer)
  timer = setInterval(() => document.visibilityState === 'visible' && (loadDevices(), loadTasks()), 4000)
}
sb.auth.onAuthStateChange((event, s) => {
  if (s) enter(s)
  else if (event === 'SIGNED_OUT') showLogin()
})
const code = new URLSearchParams(location.search).get('code')
if (code) {
  const { error } = await sb.auth.exchangeCodeForSession(code)
  history.replaceState(null, '', '/app')
  if (error) say('Google sign-in did not complete. Please try again.')
}
const { data } = await sb.auth.getSession()
data.session ? enter(data.session) : showLogin()
