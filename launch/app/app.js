// ocade.in/app: online chat, offline chat and OCADE Control in one shell, each with its own history.
// Uses supabase-js's default session storage, so a sign-in on any ocade.in page carries over.
import { createClient } from '@supabase/supabase-js'
import { detectDevice, MOBILE_PLATFORMS } from './detect.js'
import * as offline from './offline.js'
import { icon } from './icons.js'
import { contextMenu, keyLabel } from './ui.js'
import { render as markdown } from './markdown.js'
import { accountStore, autoTitle, files, prefs, setPref, wipeWork } from './store.js'
import { renderPage, SECTIONS } from './pages.js'
import { SWARM, progress, swarmLanes, swarmSteps } from './swarm.js'
import { openCanvas } from './canvas.js'
import { addRecipe } from './recipes.js'
import { LANGUAGES, languageName, setLanguage } from './i18n.js'
import { mentionMenu } from './mention.js'
import { mountComposer, size } from './composer.js'
import { openPlus } from './plus.js'
import { MAKES, make, takeBack, wanted } from './chat-make.js'
import { large, madeCard } from './result.js'
import { resultWait } from './made.js'
import { docx, printPdf, slug } from './docs.js'
import { COMMANDS as SLASH, parse as parseCommand, slashMenu } from './slash.js'
import { LIMITS, base64 } from './intake.js'
import { onboard, startTour } from './onboard.js'
import { renderFormPanel, reopenFormPanel } from './formpanel.js'
import { connectFlow } from './connect.js'
import { isInstalled, mountInstallButton } from './install.js'
import { watchRelease } from './release.js'
import { activityPage, permissionsPage, skillsPage, speedCard } from './control-pages.js'
import { isAction } from './device-actions.js'
import { startSync, syncOn } from './sync.js'
import { watchCrashes } from './crash.js'
import { mountVoice, spoken } from './voice.js'
import { addPlace, placeOf } from './nearby.js'
import { busy, forgetLoaded, openPart, shape } from './loading.js'

const BASE = 'https://sazhgaisyhkdbrooycdv.supabase.co'
const KEY = document.body.dataset.key
const sb = createClient(BASE, KEY, { auth: { flowType: 'pkce', detectSessionInUrl: false } })
const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]
/** Element builder: `el('button', { className, onclick }, ...children)`; children may be strings or nodes. */
export const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) if (v !== undefined) node[k] = v
  node.append(...kids.flat().filter(k => k !== '' && k != null && k !== false))
  // Every field gets a name, so browsers can autofill and label it (Chrome flags fields with neither id nor name).
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(node.tagName) && !node.id && !node.name)
    node.name = (props.ariaLabel || props.placeholder || tag).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
  return node
}
export const iconButton = (name, label, onclick, extra = {}) =>
  el('button', { type: 'button', className: 'icon-btn', title: label, ariaLabel: label, onclick, ...extra }, icon(name, 17))
const MODES = { online: 'Online chat', offline: 'Offline chat', control: 'OCADE Control' }
const device = detectDevice()
const state = { session: null, account: null, store: null, route: { view: 'online' }, conv: null, devices: [], tasks: new Map(),
  busy: new Map(), installing: null, offlineReady: false, staff: false, usage: null,
  site: { flags: {}, models: { choices: [] }, limits: null, terms: null }, notices: [] }
export const ctx = { state, sb, say, ask, openMenu, go, el, iconButton, refresh: () => route(), copy, copyLink, download, api: (...a) => api(...a), prefs, markdown, setupOffline, removeOffline,
  loadDevices, signOut, applyPrefs, applyLanguage, openConversation, newChat, useRecipe, cancelTask, MODES, deviceIsPhone: d => MOBILE_PLATFORMS.has(String(d.platform).toLowerCase()),
  deviceOnline: d => Boolean(d.last_seen && Date.now() - new Date(d.last_seen) < 20000), online: () => navigator.onLine, offline, device }

document.body.dataset.device = device
if (device === 'phone') document.documentElement.classList.add('touch')
for (const node of $$('[data-icon]')) node.prepend(icon(node.dataset.icon, node.classList.contains('icon-btn') || node.id === 'send' ? 18 : 17))

// ---------- appearance ----------
function applyPrefs() {
  const p = prefs()
  const root = document.documentElement
  root.dataset.theme = p.theme === 'system' ? '' : p.theme
  if (p.theme === 'system') delete root.dataset.theme
  root.style.setProperty('--accent', p.accent)
  // White text on light accents is unreadable: pick the text colour from the accent's luminance.
  const [r, g, b] = [1, 3, 5].map(i => parseInt(p.accent.slice(i, i + 2), 16) / 255)
  root.style.setProperty('--on-accent', 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? '#0a0a0a' : '#ffffff')
  root.dataset.font = p.fontSize
  root.dataset.caret = p.caret
  root.dataset.density = p.density
  if (p.glass === 'off') delete root.dataset.glass
  else root.dataset.glass = p.glass
  if (p.reduceMotion === 'system') delete root.dataset.motion
  else root.dataset.motion = p.reduceMotion
  root.toggleAttribute('data-contrast', p.contrast)
  root.toggleAttribute('data-underline', p.underlineLinks)
  $('#app').classList.toggle('collapsed', !p.sidebar)
  // Folded to icons, each one says its name, and the one button that folds the side bar opens it again.
  for (const n of $$('.side-nav > :not(.side-group), .side-new, .side-link')) n.title = p.sidebar ? '' : n.textContent.replace(/(Ctrl|Beta|Not set up).*/s, '').trim()
  const fold = $('.side-head [data-action=toggle-sidebar]')
  fold.ariaLabel = p.sidebar ? 'Close sidebar' : 'Open sidebar'
  fold.title = fold.ariaLabel + ' (Ctrl+Shift+S)'
  const dark = p.theme === 'dark' || (p.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  const toggle = $('#theme-toggle')
  toggle.replaceChildren(icon(dark ? 'sun' : 'moon', 18))
  toggle.ariaLabel = dark ? 'Light mode' : 'Dark mode'
}
applyPrefs()
// Another language is in place before the first real screen shows; a slow translation never holds the app up for long.
const languageReady = prefs().uiLang && prefs().uiLang !== 'en'
  ? Promise.race([Promise.resolve().then(() => applyLanguage()).catch(() => {}), new Promise(done => setTimeout(done, 1500))]) : null
$('#theme-toggle').onclick = () => {
  const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches)
  setPref('theme', dark ? 'light' : 'dark')
  applyPrefs()
}
// The opening animation plays once per device, in the installed app only, and never with reduced motion.
const INTRO_MS = 1100
const intro = isInstalled() && !localStorage.getItem('ocade.intro') && !matchMedia('(prefers-reduced-motion: reduce)').matches && prefs().reduceMotion !== 'reduce'
if (intro) {
  localStorage.setItem('ocade.intro', '1')
  $('#boot').classList.add('intro')
}
const ready = async () => {
  if (languageReady) await languageReady
  setTimeout(() => $('#boot').classList.add('done'), intro ? Math.max(0, INTRO_MS - performance.now()) : 0)
  // The worker keeps the whole app on the device. Fetching that waits until the first screen stands.
  if ('serviceWorker' in navigator) setTimeout(() => navigator.serviceWorker.register('/sw.js').catch(() => {}), 1000)
}
for (const node of document.querySelectorAll('[data-install]')) mountInstallButton(node, say)

// Safari sends the Enter that only accepts a Hindi, Japanese or Chinese suggestion as a plain Enter (key code 229).
addEventListener('keydown', e => { if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) e.stopImmediatePropagation() }, true)

// ---------- feedback ----------
let noticeTimer
/** A short status message; `action` adds one button such as Undo. */
function say(text, action) {
  const box = $('#notice')
  clearTimeout(noticeTimer)
  box.replaceChildren(text ? el('span', { textContent: text }) : '')
  if (text && action) box.append(el('button', { type: 'button', textContent: action.label, onclick: () => { box.replaceChildren(); action.run() } }))
  if (text) noticeTimer = setTimeout(() => box.replaceChildren(), action ? 8000 : 4500)
}
document.addEventListener('ocade:stale', () => say(navigator.onLine ? 'This could not be refreshed. You see what was here before.' : 'You are offline. You see what was here before.'))
addEventListener('ocade:quota', () => say('This browser is out of storage space. Delete old chats or files in Settings → Data controls.'))

/** Confirm or prompt in a dialog. Resolves true / the entered text, or null when cancelled. */
/** `long` asks for a text of any length, with its line breaks, instead of one line. */
function ask({ title, text = '', ok = 'Continue', input, value = '', danger = false, type = 'text', long = false }) {
  const d = $('#ask-dialog')
  $('#ask-title').textContent = title
  $('#ask-text').textContent = text
  $('#ask-text').hidden = !text
  $('#ask-ok').textContent = ok
  $('#ask-ok').className = 'btn ' + (danger ? 'danger solid' : 'primary')
  if (long !== ($('#ask-input').tagName === 'TEXTAREA')) $('#ask-input').replaceWith(long ? el('textarea', { id: 'ask-input', rows: 8 }) : el('input', { id: 'ask-input' }))
  $('#ask-input').maxLength = long ? 400000 : 300
  $('#ask-input').hidden = $('#ask-label').hidden = !input
  $('#ask-label').textContent = input || ''
  $('#ask-input').value = value
  if (!long) $('#ask-input').type = type
  $('#ask-input').required = Boolean(input)
  d.showModal()
  if (input) $('#ask-input').select()
  // Enter confirms. Implicit form submission would pick the first button, which is Cancel.
  $('#ask-input').onkeydown = e => { if (e.key === 'Enter' && !long && !e.isComposing && $('#ask-input').value.trim()) { e.preventDefault(); d.close('ok') } }
  return new Promise(resolve => {
    d.onclose = () => resolve(d.returnValue === 'ok' ? (input ? $('#ask-input').value.trim() || null : true) : null)
    d.returnValue = ''
  })
}

/** A menu anchored to a button; arrow keys move, Escape closes and returns focus. */
function openMenu(anchor, items, at) {
  const menu = $('#menu')
  menu.replaceChildren(
    ...items.filter(Boolean).map(item =>
      item === '-' ? el('hr') : item.label && !item.run && !item.href ? el('div', { className: 'label', textContent: item.label })
        : el(item.href ? 'a' : 'button', { type: item.href ? undefined : 'button', role: item.checked === undefined ? 'menuitem' : 'menuitemcheckbox', ariaChecked: item.checked === undefined ? undefined : String(item.checked), className: item.danger ? 'danger' : '', href: item.href || undefined,
          disabled: Boolean(item.disabled), title: item.hint || '', tabIndex: -1,
          onclick: () => { closeMenu(); item.run?.() } }, item.icon ? icon(item.icon, 16) : '',
          item.sub ? el('span', { className: 'menu-two' }, el('span', { textContent: item.text }), el('small', { textContent: item.sub })) : item.text,
          item.keys ? el('kbd', { textContent: keyLabel(item.keys) }) : ''))
  )
  menu.hidden = false
  const box = at ? new DOMRect(at.x, at.y) : anchor.getBoundingClientRect() // a right click opens at the pointer
  const { width, height } = menu.getBoundingClientRect()
  menu.style.left = Math.max(8, Math.min(box.left, innerWidth - width - 8)) + 'px'
  menu.style.top = (box.bottom + height + 8 > innerHeight ? Math.max(8, box.top - height - 4) : box.bottom + 4) + 'px'
  anchor.setAttribute('aria-expanded', 'true')
  menu.anchor = anchor
  menu.tabIndex = -1
  ;(menu.querySelector('[role^=menuitem]:not(:disabled)') || menu).focus()
}
function closeMenu() {
  const menu = $('#menu')
  if (menu.hidden) return
  menu.hidden = true
  menu.anchor?.setAttribute('aria-expanded', 'false')
  menu.anchor?.focus({ preventScroll: true })
}
$('#menu').onkeydown = e => {
  const items = [...$('#menu').querySelectorAll('[role^=menuitem]:not(:disabled)')]
  const at = items.indexOf(document.activeElement)
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault()
    items.at(e.key === 'Home' ? 0 : -1)?.focus()
  } else if (e.key === 'Escape' || e.key === 'Tab') {
    e.preventDefault()
    closeMenu()
  }
}
addEventListener('pointerdown', e => !$('#menu').contains(e.target) && !$('#menu').anchor?.contains(e.target) && closeMenu())

/** Safari copies only straight after a tap. A link that had to be fetched first is then offered with its own button. */
async function copyLink(url, action) {
  const copied = await navigator.clipboard?.writeText(url).then(() => true, () => false)
  if (copied) say('Link copied: ' + url, action)
  else say('Your link is ready: ' + url, { label: 'Copy link', run: () => copy(url) })
}
async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text)
    if (button) {
      // Pressed again while the tick shows: the icon to come back is still the button's own.
      button.own ??= button.firstChild
      clearTimeout(button.back)
      button.replaceChildren(icon('check', 17))
      button.back = setTimeout(() => button.replaceChildren(button.own), 1200)
    } else say('Copied')
  } catch {
    say('Copying is blocked in this browser. Select the text and copy it instead.')
  }
}
function download(name, blob) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

// ---------- network ----------
async function api(route, body, signal) {
  const r = await fetch(`${BASE}/functions/v1/ocade-app/${route}`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + state.session.access_token },
    body: JSON.stringify(body)
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(data.error || 'error'), { status: r.status, data })
  return data
}
/** An AI request that can be stopped. No answer in this time means none will come; the wait for a person's Allow does not count. */
ctx.call = async (route, body, signal) => {
  const controller = new AbortController()
  const stop = () => controller.abort()
  if (signal?.aborted) stop()
  signal?.addEventListener('abort', stop)
  let late = false
  const limit = setTimeout(() => { late = true; stop() }, 170_000)
  try {
    return await api(route, body, controller.signal)
  } catch (e) {
    throw late ? new Error('late') : e
  } finally {
    clearTimeout(limit)
    signal?.removeEventListener('abort', stop)
  }
}
/** What went wrong with an online answer, in words that say what to do. */
ctx.problem = error => ERRORS[error.message]?.() || (error.status === 429 ? ERRORS.chat_limit()
  : error.status === 403 ? 'Online chat is turned off for this account. Contact support if this is unexpected.'
    : error.status === 503 ? 'Online chat is paused for maintenance. Try again soon, or use offline chat.'
      : !navigator.onLine || error instanceof TypeError ? 'Connection lost. Retry when you are back online.' : 'OCADE could not answer just now. Retry in a moment.')
// Interface language: translated on this device when the browser can, else online once and cached.
const translateOnline = body => (state.session && navigator.onLine ? api('translate', body) : Promise.reject(new Error('offline')))
function applyLanguage() {
  return setLanguage(prefs().uiLang || 'en', translateOnline)
}
/** Offline, the strip only offers offline chat when it is ready: its model cannot be downloaded without internet. */
function drawNetGate() {
  $('#net-gate-text').textContent = state.offlineReady ? "You're offline. Online chat and OCADE Control need the internet."
    : "You're offline. What you type is kept; send it when you are back online."
  $('#net-gate-link').hidden = !state.offlineReady
}
$('#net-gate-link').onclick = e => { e.preventDefault(); switchMode('offline') }
function showNetwork() {
  const on = navigator.onLine
  drawNetGate()
  document.body.classList.toggle('is-offline', !on)
  $('#net').textContent = !on ? 'Offline' : state.session ? 'Online' : 'Offline account'
  $('#net-gate').hidden = on || !['online', 'control'].includes(state.route.view)
}
/** The connection came or went: what is on screen stays, with everything typed into it. Only what depends on it changes. */
function applyNetwork() {
  showNetwork()
  if (!state.account) return
  if (state.route.view in MODES) {
    for (const m of state.conv?.messages || []) if (!$(`#messages [data-id="${m.id}"] .edit-box`)) rerender(state.conv, m)
    refreshOffline()
    updateComposer()
  } else if (!(state.route.view in STUDIOS) && !typed) route()
}
let typed = false // something was entered on the page on screen
$('#page').addEventListener('input', () => { typed = true })
addEventListener('online', applyNetwork)
addEventListener('offline', applyNetwork)

// ---------- accounts known on this device (for offline use) ----------
const knownAccounts = () => JSON.parse(localStorage.getItem('ocade.accounts') || '[]')
function remember(user) {
  const list = knownAccounts().filter(a => a.id !== user.id)
  list.unshift({ id: user.id, email: user.email || 'Account' })
  localStorage.setItem('ocade.accounts', JSON.stringify(list.slice(0, 10)))
}
export function forget(id) {
  localStorage.setItem('ocade.accounts', JSON.stringify(knownAccounts().filter(a => a.id !== id)))
  return accountStore(id).wipe()
}
/** Everything of the person on screen. An open document or project is left first: it saves itself on the way out. */
async function clearBrowser() {
  if (!(state.route.view in MODES)) {
    const left = new Promise(resolve => addEventListener('hashchange', resolve, { once: true }))
    location.hash = '#/online'
    await left
  }
  await forget(state.account.id)
  await wipeWork()
}
ctx.clearBrowser = clearBrowser
ctx.knownAccounts = knownAccounts
ctx.forget = forget

// ---------- sign-in ----------
function showLogin() {
  ready()
  $('#app').hidden = true
  $('#login').hidden = false
  $('#login-offline').hidden = navigator.onLine
  if (sessionStorage.getItem('ocade.ended')) {
    sessionStorage.removeItem('ocade.ended')
    say('This device was signed out from another device.')
  }
}
$('#google').onclick = () => busy($('#google'), async () => {
  if (!navigator.onLine) return say('Connect to the internet to sign in.')
  document.cookie = 'ocade_next=app; path=/; max-age=600; samesite=lax; secure'
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/auth/callback' } })
  if (error) say('Google sign-in could not start. Try again.')
})
// Password sign-in, for people who set one in Settings → Security. New accounts start with an email code.
$('#use-password').onclick = () => {
  const on = $('#password').hidden
  for (const n of $$('.pw')) n.hidden = !on
  $('#password').required = on
  $('#send-code').textContent = on ? 'Sign in' : 'Email me a code'
  $('#use-password').textContent = on ? 'Email me a code instead' : 'Use a password instead'
  ;(on ? $('#password') : $('#email')).focus()
}
/** Only a refusal by the server is the person's mistake; anything else is ours or the connection's. */
const signInProblem = (error, refused) => error.status === 429 ? 'Too many tries. Wait a minute and try again.'
  : !error.status || error.status >= 500 ? 'OCADE could not be reached. Check your connection and try again in a moment.' : refused
$('#email-form').onsubmit = async e => {
  e.preventDefault()
  const email = $('#email').value.trim()
  if (!$('#password').hidden) {
    const { error } = await busy($('#send-code'), () => sb.auth.signInWithPassword({ email, password: $('#password').value }))
    $('#password').value = ''
    if (error) say(signInProblem(error, 'That email and password did not match. Use an email code if you have not set a password.'))
    return
  }
  const { error } = await busy($('#send-code'), async () => {
    await fetch(`${BASE}/functions/v1/ocade-app/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY }, body: JSON.stringify({ email })
    }).catch(() => null)
    return sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } })
  })
  if (error) return say(error.status === 429 ? 'Too many codes requested. Wait a minute and try again.' : signInProblem(error, 'We could not send a code. Check the address and try again.'))
  // A sign-in link is only honoured in the browser that asked for it (see start()).
  localStorage.setItem('ocade.pendingOtp', String(Date.now()))
  $('#code-to').textContent = email
  loginStep(true)
}
/** One question at a time: once a code is on its way, only the code is asked for. */
function loginStep(code) {
  $('.auth-card').dataset.step = code ? 'code' : ''
  $('.auth-card h1').textContent = code ? 'Check your email' : 'Sign in to OCADE'
  $('#code-form').hidden = !code
  $('#code').value = ''
  $(code ? '#code' : '#email').focus()
}
$('#code-back').onclick = () => loginStep(false)
$('#code-form').onsubmit = async e => {
  e.preventDefault()
  const token = $('#code').value.replace(/\D/g, '')
  const { error } = await busy(e.submitter || $('#code-form .primary'), () => sb.auth.verifyOtp({ email: $('#email').value.trim(), token, type: 'email' }))
  if (error) say(signInProblem(error, 'That code did not match or has expired. Request a new one.'))
}

// Full-page workspaces beside the chats, each its own module.
// Full-page views around OCADE Control: (page, ctx, id).
const CONTROL_PAGES = { permissions: permissionsPage, activity: activityPage, skills: skillsPage }
// Links that do something once instead of showing a page: app shortcuts, shares and notifications.
const ONCE = { stop: () => stopEverything(), shared: () => takeShare(), task: id => openTask(id), connect: id => ctx.approveConnect(id),
  // Addresses of the former studios: a new chat with the matching choice in its box, and an old file opens in Files.
  studio: (_, query) => fromStudio('picture', query), create: (_, query) => fromStudio('video', query), business: (_, query) => fromStudio('doc', query) }
function fromStudio(kind, query) {
  const q = new URLSearchParams(query)
  history.replaceState(null, '', q.get('open') ? '#/files?open=' + encodeURIComponent(q.get('open')) : '#/online')
  route()
  if (q.get('open')) return
  if (q.get('q')) chatBox.set(q.get('q'))
  makeNext(kind)
}
/** A new chat that goes on with something the person has: what they write next changes it. */
ctx.startWith = t => {
  newChat('online')
  setTimeout(() => chatBox.adopt([{ thing: { kind: t.kind, name: t.name, ref: t.ref, ...(t.drawn ? { drawn: true } : {}) }, file: { name: t.name, size: 0 }, kind: 'thing', url: '' }]), 0)
}
// Each studio is a file of its own, fetched when its link is first pointed at or opened: [its function, its name].
const part = get => { let once; return () => (once ??= get().catch(e => { once = null; throw e })) }
const STUDIOS = {
  code: [part(() => import('./madee.js').then(m => m.codePage)), 'Code'], study: [part(() => import('./study.js').then(m => m.studyPage)), 'Study'],
  admin: [part(() => import('./owner.js').then(m => m.ownerPage)), 'the dashboard']
}
for (const event of ['pointerover', 'focusin', 'touchstart'])
  $('#sidebar').addEventListener(event, e => STUDIOS[e.target.closest?.('[data-nav]')?.dataset.nav]?.[0]().catch(() => {}), { passive: true })
function openStudio(view, value) {
  const [get, name] = STUDIOS[view]
  const page = $('#page')
  const route = state.route
  openPart(page, { kind: view === 'admin' ? 'page' : view, what: `Opening ${name}…`, get, here: () => state.route === route, open: draw => draw(page, ctx, value) })
}

// ---------- routing: #/online/<id>, #/offline, #/control/<id>, #/settings/<section>, #/files … ----------
function parse() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?')
  // A link cut in the middle of a %-code cannot be decoded: it is then an address that leads nowhere, not a crash.
  const [view = 'online', id = ''] = path.split('/').map(part => { try { return decodeURIComponent(part) } catch { return part } })
  return { view: view || 'online', id, query }
}
function go(hash) {
  if (location.hash === hash) route()
  else location.hash = hash
}
addEventListener('hashchange', () => route())

function route() {
  if (!state.account) return
  const r = (state.route = parse())
  const chat = r.view in MODES
  if (Object.hasOwn(ONCE, r.view)) return void ONCE[r.view](r.id, r.query)
  if (!chat && !['library', 'recipes', 'files', 'projects', 'memory', 'devices', 'apps', 'settings', 'project', ...Object.keys(CONTROL_PAGES), ...Object.keys(STUDIOS)].includes(r.view)) return go('#/online')
  if ((r.view === 'offline' && !flagOn('offline_chat')) || (r.view === 'control' && !flagOn('control'))) return go('#/online')
  document.body.dataset.view = r.view
  const nav = r.view === 'offline' ? 'online' : r.view === 'library' ? 'files' : MANAGE[r.view] ? 'control' : r.view === 'project' ? 'projects' : r.view === 'admin' && r.id === 'roles' ? 'staff' : r.view
  for (const a of $$('[data-nav]')) a.dataset.nav === nav ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')
  $('#chat-view').hidden = !chat
  $('#page').hidden = chat
  showNetwork()
  typed = false
  if ($('#app').classList.contains('drawer')) toggleSidebar(false)
  $('#manage').hidden = nav !== 'control'
  if (chat) {
    state.mode = r.view
    const conv = r.id ? state.store.get(r.id) : null
    if (r.id && (!conv || conv.mode !== r.view || conv.deletedAt)) return go('#/' + r.view)
    openConversation(conv)
  } else {
    state.conv = null
    $('#view-title').textContent = r.view === 'project' ? state.store.folders().find(f => f.id === r.id)?.name || 'Project'
      : r.view === 'settings' ? 'Settings' : TITLES[r.view] || MANAGE[r.view]?.[0] || $(`[data-nav=${r.view}]`)?.textContent.trim() || 'OCADE'
    $('#top-actions').replaceChildren()
    if (r.view === 'admin') {
      $('#view-title').textContent = 'Owner dashboard'
      openStudio('admin', r.id)
    } else if (STUDIOS[r.view]) {
      $('#view-title').textContent = STUDIOS[r.view][1]
      openStudio(r.view, r.query)
    } else if (CONTROL_PAGES[r.view]) {
      const inner = el('div', { className: 'page-in' })
      $('#page').replaceChildren(inner)
      CONTROL_PAGES[r.view](inner, ctx, r.id)
    } else renderPage($('#page'), r, ctx)
  }
  renderHistory()
  renderAgentsBar()
}

/** Smooth scrolling, unless the person or their system asked for less movement. */
const glide = () => (prefs().reduceMotion === 'reduce' || (prefs().reduceMotion !== 'full' && matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth')

// ---------- sidebar ----------
const NARROW = '(max-width: 900px)'
function toggleSidebar(force) {
  const shell = $('#app')
  if (matchMedia(NARROW).matches) {
    const open = force ?? !shell.classList.contains('drawer')
    shell.classList.toggle('drawer', open)
    $('.scrim').hidden = !open
    if (open) $('#sidebar a[aria-current], #new-chat').focus()
    else if ($('#sidebar').contains(document.activeElement)) $('.topbar [data-action=toggle-sidebar]')?.focus()
  } else {
    setPref('sidebar', force ?? !prefs().sidebar)
    applyPrefs()
  }
}
$$('[data-action=toggle-sidebar]').forEach(b => (b.onclick = () => toggleSidebar()))
// On a phone, tapping any page in the drawer closes it, the current page included (that tap changes no route).
$('#sidebar').addEventListener('click', e => {
  if (e.target.closest('a[href^="#/"]') && $('#app').classList.contains('drawer')) toggleSidebar(false)
})
$('#sidebar').addEventListener('keydown', e => { if (e.key === 'Escape' && $('#app').classList.contains('drawer')) toggleSidebar(false) })
/** What belongs to OCADE Control and is set up or looked up now and then: one menu in its top bar, on each of its pages. */
const MANAGE = { devices: ['Connected devices', 'devices'], skills: ['Skills', 'spark'], activity: ['Activity', 'history'], permissions: ['Permissions', 'shield'], apps: ['Apps and connectors', 'plug'] }
$('#manage').onclick = e => openMenu(e.currentTarget, Object.entries(MANAGE).filter(([view]) => view !== 'apps' || flagOn('connectors'))
  .map(([view, [text, icon]]) => ({ text, icon, href: '#/' + view })))
$('[data-action=search]').onclick = () => openPalette()
$('#new-chat').onclick = () => newChat()
$('#profile').onclick = e =>
  openMenu(e.currentTarget, [
    { label: state.account.email },
    { text: 'Profile', icon: 'user', run: () => go('#/settings/profile') },
    { text: 'Settings', icon: 'settings', run: () => go('#/settings') },
    { text: 'Keyboard shortcuts', icon: 'apps', run: () => go('#/settings/shortcuts') },
    { text: 'Help and support', icon: 'link', run: () => go('#/settings/help') },
    state.staff && { text: 'Owner dashboard', icon: 'chart', run: () => go('#/admin') },
    { text: 'OCADE home page', icon: 'link', href: '/' },
    { text: 'Invest in OCADE', icon: 'chart', href: '/#invest' },
    { text: 'Take the tour', icon: 'spark', run: () => startTour(ctx) },
    '-',
    state.session ? { text: 'Sign out', icon: 'logout', run: signOut } : { text: 'Sign in', icon: 'user', run: () => { state.account = null; showLogin() } }
  ])

function saveRecipe(goal) {
  addRecipe(state.account.id, { title: autoTitle(goal), goal })
  say('Saved to your jobs.', { label: 'Open', run: () => go('#/recipes') })
}
/** Opens a new OCADE Control task with the recipe typed in and Swarm on, ready to send. */
function useRecipe(goal) {
  state.store.setDraft('new-control', goal)
  $('#team').setAttribute('aria-pressed', 'true')
  go('#/control')
}
function newChat(mode = state.route.view in MODES ? state.route.view : state.store?.settings().defaultMode || 'online') {
  // From another page the message box appears only once the address has changed.
  if ($('#chat-view').hidden) addEventListener('hashchange', () => $('#prompt').focus(), { once: true })
  go('#/' + mode)
  $('#prompt').focus()
}

const DAY = 864e5
function renderHistory() {
  const mode = state.route.view in MODES ? state.route.view : state.mode || 'online'
  $('#history-title').textContent = MODES[mode] === 'OCADE Control' ? 'Tasks' : 'Chats'
  const list = state.store.list(mode)
  const now = Date.now()
  const groups = [['Pinned', c => c.pinned], ['Today', c => now - c.updated < DAY], ['Previous 7 days', c => now - c.updated < 7 * DAY],
    ['Previous 30 days', c => now - c.updated < 30 * DAY], ['Older', () => true]]
  const seen = new Set()
  const out = []
  for (const [label, test] of groups) {
    const items = list.filter(c => !seen.has(c.id) && test(c))
    items.forEach(c => seen.add(c.id))
    if (items.length) out.push(el('div', { className: 'group-label', textContent: label }), ...items.map(historyRow))
  }
  $('#history').replaceChildren(...(out.length ? out : [el('p', { className: 'history-empty', textContent: mode === 'control' ? 'Tasks you send appear here.' : 'Your chats appear here.' })]))
}
function historyRow(c) {
  const running = state.busy.has(c.id) || (c.mode === 'control' && c.messages.some(m => m.taskId && ['queued', 'running'].includes(state.tasks.get(m.taskId)?.status)))
  const row = el('div', { className: 'convo' + (c.id === state.conv?.id ? ' current' : '') },
    el('a', { href: `#/${c.mode}/${c.id}`, title: c.title }, c.pinned ? icon('pin', 13) : '', el('span', { textContent: c.title }), running ? el('span', { className: 'pill run', textContent: 'Working' }) : ''),
    iconButton('more', 'Options for ' + c.title, e => openMenu(e.currentTarget, conversationMenu(c)), { ariaHasPopup: 'menu' }))
  return contextMenu(ctx, row, () => conversationMenu(c))
}
export function conversationMenu(c) {
  const s = state.store
  return [
    { text: c.pinned ? 'Unpin' : 'Pin', icon: 'pin', run: () => { s.update(c.id, { pinned: !c.pinned }); route() } },
    { text: 'Rename', icon: 'edit', run: () => renameConversation(c) },
    { text: 'Move to project', icon: 'folder', run: () => moveToProject(c) },
    { text: 'Export', icon: 'download', run: () => exportConversation(c) },
    c.mode === 'online' && ctx.flagOn?.('share') && { text: 'Share link', icon: 'share', run: () => shareConversation(c) },
    { text: c.archived ? 'Unarchive' : 'Archive', icon: 'archive', run: () => {
      s.update(c.id, { archived: !c.archived })
      if (state.conv?.id === c.id && c.archived) go('#/' + c.mode)
      else route()
      say(c.archived ? 'Chat archived' : 'Chat restored from archive', { label: 'Undo', run: () => { s.update(c.id, { archived: !c.archived }); route() } })
    } },
    '-',
    { text: 'Delete', icon: 'trash', danger: true, run: () => deleteConversation(c) }
  ]
}
async function renameConversation(c) {
  const title = await ask({ title: 'Rename chat', input: 'Name', value: c.title, ok: 'Save' })
  if (title) state.store.update(c.id, { title: title.slice(0, 120), titleAuto: false })
  route()
}
async function moveToProject(c) {
  const folders = state.store.folders()
  const anchor = $('#menu').anchor || $('#view-title')
  openMenu(anchor, [
    { label: 'Move to project' },
    ...folders.map(f => ({ text: f.name, icon: c.folder === f.id ? 'check' : 'folder', run: () => { state.store.update(c.id, { folder: f.id }); say('Moved to ' + f.name); route() } })),
    c.folder && { text: 'Remove from project', icon: 'close', run: () => { state.store.update(c.id, { folder: null }); route() } },
    '-',
    { text: 'New project…', icon: 'plus', run: async () => {
      const name = await ask({ title: 'New project', input: 'Project name', ok: 'Create' })
      if (!name) return
      state.store.update(c.id, { folder: state.store.addFolder(name).id })
      say('Moved to ' + name)
      route()
    } }
  ])
}
function deleteConversation(c) {
  state.store.remove(c.id)
  if (state.conv?.id === c.id) go('#/' + c.mode)
  else route()
  say('Chat moved to Recently deleted', { label: 'Undo', run: () => { state.store.restore(c.id); route() } })
}
const transcript = c => `# ${c.title}\n\n${MODES[c.mode]} · ${new Date(c.created).toLocaleString()}\n\n` +
  c.messages.map(m => `**${m.role === 'user' ? 'You' : 'OCADE'}** (${new Date(m.at).toLocaleString()})\n\n${m.text || ''}`).join('\n\n---\n\n')
function exportConversation(c) {
  const name = c.title.replace(/[^\w -]+/g, '').trim().slice(0, 60) || 'chat'
  download(name + '.md', new Blob([transcript(c)], { type: 'text/markdown' }))
}
/** A public, read-only link to a snapshot of the chat (as ChatGPT and Claude share links). */
async function shareConversation(c) {
  if (!flagOn('share') || !state.session) return exportConversation(c)
  if (!(await ask({ title: 'Create a link to this chat?', text: 'Anyone with the link can read the chat as it is now. Attachments are not included. You can delete the link in Settings → Data controls.', ok: 'Create link' }))) return
  try {
    const { id } = await api('share', { title: c.title, messages: c.messages.filter(m => m.text && m.state !== 'error').map(m => ({ role: m.role, text: m.text })) })
    const url = location.origin + '/s/' + id
    await copyLink(url, { label: 'Open', run: () => open(url, '_blank', 'noopener') })
    if (navigator.share && device === 'phone') navigator.share({ title: c.title, url }).catch(() => {})
  } catch (e) {
    say(ERRORS[e.message]?.() || 'The link could not be created. Try again.')
  }
}

// ---------- conversation view ----------
// In a chat one tap gives a first answer, so each of these is complete as it stands; the first one asks for a file.
// A device task is only typed in: it acts on the computer, so the person reads it and sends it.
const ABOUT_FILE = { online: 'Summarise this in a few clear points.', offline: 'Describe this picture.' }
const SUGGEST = {
  online: ['Summarise a file or photo', 'Write a polite follow-up email', 'Plan a week of meals on a budget', 'Explain how loan interest works, with an example'],
  offline: ['Describe a photo', 'Write a short thank-you note', 'Suggest ten names for a small shop', 'Explain what "access denied" means'],
  control: ['Create a budget spreadsheet for my shop and open it', 'Write tomorrow\'s meeting notes in a document', 'Open Settings and turn on dark mode', 'Take a screenshot of my screen']
}
function suggestion(text, i) {
  const mode = state.mode
  const file = !i && mode !== 'control'
  return el('button', { type: 'button', hidden: file && !flagOn('attachments'), onclick: async () => {
    if (file) {
      chatBox.pickFiles('', () => {
        if ($('#prompt').value.trim() || !chatBox.files().length) return
        chatBox.set(ABOUT_FILE[mode]) // the question is ready too, so Send is the only step left
        $('#send').focus()
      })
    } else if (mode === 'control') {
      chatBox.set(text)
      $('#prompt').focus()
    } else {
      const typed = $('#prompt').value // something already being written stays in the box
      await send(text)
      if (!typed.trim()) return
      chatBox.set(typed)
    }
  } }, file ? icon('attach', 16) : '', el('span', { textContent: text }))
}
// Pages that are a part of another one, so the menu has no line for them.
const TITLES = { library: 'Saved answers' }
const GREETING = { online: 'What can I help with?', offline: 'Private and on this device', control: 'What should your device do?' }
function openConversation(conv) {
  const mode = state.mode
  const open = conv && conv === state.conv
  if (!open) state.make = null
  state.conv = conv
  $('#view-title').textContent = conv ? conv.title : MODES[mode]
  $('#device').hidden = mode !== 'control'
  $('#prompt').dataset.mentions = mode === 'control' ? 'on' : 'off'
  if (mode !== 'control') mentions.reset()
  drawNote()
  const actions = $('#top-actions')
  actions.replaceChildren()
  if (conv) {
    actions.append(iconButton('more', 'Chat options', e => openMenu(e.currentTarget, conversationMenu(conv)), { ariaHasPopup: 'menu' }))
    if (conv.mode !== 'offline') actions.prepend(conv.mode === 'online' && flagOn('share')
      ? iconButton('share', 'Share link', () => shareConversation(conv)) : iconButton('download', 'Export', () => exportConversation(conv)))
  }
  if (mode === 'control') renderDeviceSelect()
  renderEmpty()
  renderThread(open)
  if (mode === 'control') mentions.set(JSON.parse(state.store.draft('apps.' + draftKey()) || '[]'))
  chatBox.load()
  refreshOffline()
}
/** The line under the message box: where the words go, and whose key pays. */
function drawNote() {
  const mode = state.mode
  $('#composer-note').textContent = mode === 'offline' ? 'Runs on this device. Nothing you type here is uploaded.'
    : mode === 'control' ? 'OCADE never buys anything and stops when you press Stop.'
      : state.ownKey ? 'Uses your own API key, so nothing is counted. OCADE can make mistakes.' : 'OCADE can make mistakes. Check important information.'
}
/** What the Temporary button shows: the chat on screen, or how the next new chat will start. */
const isTemporary = () => Boolean(state.conv ? state.conv.temporary : state.temporary)
function renderEmpty() {
  const mode = state.mode
  const show = !state.conv?.messages.length && !(mode === 'offline' && !state.offlineReady)
  const temporary = mode !== 'control' && isTemporary()
  // Coming back: the last chat is one tap away.
  const last = !temporary && show ? state.store.list(mode).filter(c => c.messages.length).sort((a, b) => b.updated - a.updated)[0] : null
  $('#empty').replaceChildren(...(show ? [el('h2', { textContent: temporary ? 'Temporary chat' : GREETING[mode] }),
    temporary ? el('p', { className: 'muted temp-note', textContent: 'This chat is not saved to your history and does not use or update memory. It is gone when you leave it.' }) : '',
    ...(mode === 'control' ? deviceHint() : []),
    mode === 'control' && !state.devices.length && !state.devicesRead ? '' : el('div', { className: 'suggest' + (mode === 'control' && !state.devices.length ? ' quiet' : '') }, ...(last ? [el('a', { className: 'resume', href: `#/${mode}/${last.id}`, title: last.title }, icon('history', 16), el('span', {}, el('small', { textContent: 'Continue' }), el('strong', { textContent: last.title })))] : []),
      ...SUGGEST[mode].slice(0, last ? 2 : mode === 'control' && !state.devices.length ? 3 : 4).map(suggestion))] : []))
}
/** What a new task needs to know about the devices: still loading, none yet, or the chosen one is off. */
function deviceHint() {
  if (state.devicesRead === undefined) return [el('p', { className: 'muted', role: 'status', textContent: 'Finding your devices…' })]
  if (state.devicesRead === false) return [el('p', { className: 'muted', role: 'status', textContent: 'Your devices did not load. Check your connection. OCADE tries again by itself.' })]
  if (!state.devices.length) return [el('p', { className: 'muted', textContent: 'Connect your computer or phone once. Then type a task here and watch OCADE do it.' }),
    el('button', { type: 'button', className: 'btn primary', textContent: 'Connect a device', onclick: () => ctx.pair() })]
  const d = state.devices.find(x => x.id === $('#device').value)
  return d && !ctx.deviceOnline(d) ? [el('p', { className: 'muted' }, el('strong', { textContent: d.name }), ' ', el('span', { textContent: 'is not connected. Open OCADE on it, or send the task now: it starts when the device is back.' }))] : []
}

const LONG = 2400
/** `stay`: something changed in the chat being read, so the reader's place is kept instead of jumping to the end. */
function renderThread(stay = false) {
  const conv = state.conv
  const thread = $('#messages')
  const at = scroller.scrollTop
  thread.replaceChildren(...(conv?.messages || []).map((m, i) => messageNode(conv, m, i)))
  if (stay && !pinned) scroller.scrollTop = at
  else scrollToEnd(false)
}
function rerender(conv, m) {
  if (state.conv?.id !== conv.id) return renderHistory()
  const old = $(`#messages [data-id="${m.id}"]`)
  const i = conv.messages.indexOf(m)
  if (!old || i < 0) return renderThread()
  if (m.taskId) return redrawTask(old, messageNode(conv, m, i))
  old.replaceWith(messageNode(conv, m, i))
}
/** A task changes about every second. While it runs only its text changes, so a button being pressed stays where it is,
 * nothing fades in again, and the keyboard keeps its place. */
function redrawTask(old, fresh) {
  const [was, now] = [old, fresh].map(n => n.querySelector('.task'))
  const controls = n => n.querySelector('.task-controls')?.textContent
  const live = ['queued', 'running'].includes(now.dataset.status)
  if (live && was.dataset.status === now.dataset.status && controls(was) === controls(now)) {
    const [line, next] = [was, now].map(n => n.querySelector('.live-line'))
    if (line.textContent !== next.textContent) line.replaceChildren(...next.childNodes)
    const lanes = was.querySelector('.swarm')
    const newLanes = now.querySelector('.swarm')
    if (lanes && newLanes) lanes.replaceWith(newLanes)
    else if (newLanes) line.after(newLanes)
    const [before, after] = [was, now].map(n => n.querySelectorAll('.task-controls button'))
    before.forEach((b, i) => { b.disabled = after[i].disabled })
    return
  }
  if (old.contains($('#menu').anchor)) closeMenu() // its list was for the task as it was
  const focused = old.contains(document.activeElement)
  const name = document.activeElement?.textContent
  fresh.style.animation = 'none'
  old.replaceWith(fresh)
  scrollToEnd() // the result is longer than the line it replaces
  if (!focused) return
  const same = [...fresh.querySelectorAll('button, summary')].find(b => b.textContent === name && !b.disabled)
  if (!same) fresh.tabIndex = -1
  ;(same || fresh).focus({ preventScroll: true })
}
const waits = new Map() // the card of an answer that is making something now, by message
function messageNode(conv, m, index) {
  const node = el('article', { className: 'msg ' + m.role + (m.state === 'error' ? ' error' : ''), ariaLabel: m.role === 'user' ? 'You said' : 'OCADE said' })
  node.dataset.id = m.id
  if (m.files?.length || m.with?.length) node.append(el('div', { className: 'files-row' }, ...(m.with || []).map(t => el('button', { type: 'button', className: 'file-chip', title: 'Open ' + t.name, onclick: () => large(ctx, t) }, icon(t.kind === 'picture' ? 'image' : 'file', 15), el('span', { textContent: t.name }))), ...(m.files || []).map(fileChip)))
  const body = el('div', { className: 'body' })
  const busy = state.busy.get(conv.id)?.messageId === m.id
  if (m.taskId) body.append(taskCard(conv, m))
  else if (m.approve) body.append(approvalCard(m.approve))
  else if (busy && waits.has(m.id)) body.append(waits.get(m.id))
  else if (m.role === 'assistant' && !m.text && busy) body.append(liveLine(m.activity || (conv.mode === 'offline' ? 'Thinking on this device' : 'Thinking')))
  else if (m.role === 'assistant') body.append(markdown(m.text || '', (code, button) => copy(code, button), openCanvas))
  else body.textContent = m.text
  if (m.state === 'error') body.append(el('p', { textContent: m.error || 'OCADE could not answer.' }), index === conv.messages.length - 1 && !busy ? el('div', { className: 'row' },
    m.limit ? '' : el('button', { type: 'button', className: 'btn small', textContent: 'Try again', onclick: () => regenerate(conv, m) }),
    conv.mode === 'online' && flagOn('offline_chat') && (m.limit || state.offlineReady) ? el('button', { type: 'button', className: 'btn small', textContent: 'Ask in offline chat', onclick: () => {
      state.store.setDraft('new-offline', conv.messages[index - 1]?.text || '')
      go('#/offline')
    } }) : '',
    m.limit ? el('button', { type: 'button', className: 'btn small', textContent: 'Use my own API key', onclick: () => go('#/settings/keys') }) : '') : '')
  if (m.made?.length) body.append(...m.made.map(t => madeCard(ctx, t, { undo: m.did && !busy ? () => undoMade(conv, m) : null })))
  // An answer that only did something small, such as remembering, has no card: its Undo stands here.
  if (m.did?.length && !m.made?.length && !busy) body.append(el('button', { type: 'button', className: 'btn small', textContent: 'Undo', onclick: () => undoMade(conv, m) }))
  for (const note of m.notes || []) body.append(el('p', { className: 'muted', textContent: note }))
  if (m.failed) body.append(el('p', { className: 'muted', textContent: 'No new answer: ' + m.failed }))
  if (m.state === 'stopped') body.append(el('p', { className: 'muted', textContent: 'Stopped.' }))
  if (m.sources?.length) body.append(el('ol', { className: 'sources', ariaLabel: 'Sources' }, ...m.sources.map(s =>
    el('li', {}, el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', textContent: s.title || new URL(s.url).hostname })))))
  node.append(body)
  if ((m.text || '').length > LONG && !m.expanded) {
    node.classList.add('clamped')
    node.append(el('button', { type: 'button', className: 'link-btn more-btn', textContent: 'Show more', onclick: () => { m.expanded = true; rerender(conv, m) } }))
  } else if ((m.text || '').length > LONG) node.append(el('button', { type: 'button', className: 'link-btn more-btn', textContent: 'Show less', onclick: () => { m.expanded = false; rerender(conv, m) } }))
  if (!busy) node.append(messageActions(conv, m, index))
  if (m.taskId) contextMenu(ctx, node, () => node.querySelector('.actions').items(), 'a, details[open], .actions')
  return node
}
function fileChip(f) {
  const chip = el('button', { type: 'button', className: 'file-chip', title: `${f.name} · ${size(f.size)} · Download` }, icon(f.type?.startsWith('image/') ? 'image' : 'file', 15), el('span', { textContent: f.name }))
  chip.onclick = async () => {
    const record = await files.get(f.id).catch(() => null)
    if (!record) return say('This file is no longer stored in this browser.')
    download(record.name, record.blob)
  }
  return chip
}
const when = t => {
  const d = new Date(t)
  return Date.now() - t < DAY && d.getDate() === new Date().getDate() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}
const needsNet = mode => mode !== 'offline'
function messageActions(conv, m, index) {
  const last = index === conv.messages.length - 1
  const netless = needsNet(conv.mode) && !navigator.onLine
  const why = netless ? ' (needs internet)' : ''
  const bar = el('div', { className: 'actions' })
  const add = (name, label, run, extra) => bar.append(iconButton(name, label, run, extra))
  if (m.role === 'user') {
    add('copy', 'Copy', e => copy(m.text, e.currentTarget))
    if (conv.mode !== 'control') add('edit', 'Edit', () => editMessage(conv, m))
    // The browser was closed before the answer came: the question is still here, so it can be asked again.
    if (last && conv.mode !== 'control' && !state.busy.has(conv.id)) add('refresh', 'Retry' + why, () => { if (!state.busy.has(conv.id)) reply(conv) }, { disabled: netless })
  } else if (m.taskId) {
    if (!liveTask(m)) add('copy', 'Copy result', e => copy(m.text || taskSummary(state.tasks.get(m.taskId)), e.currentTarget))
  } else {
    add('copy', 'Copy', e => copy(m.text, e.currentTarget))
    if (last && (m.state !== 'error' || m.limit)) add('refresh', m.state === 'error' ? 'Retry' + why : 'Regenerate' + why, () => regenerate(conv, m), { disabled: netless })
  }
  bar.append(el('time', { dateTime: new Date(m.at).toISOString(), textContent: when(m.at), title: new Date(m.at).toLocaleString() }))
  const answer = m.role === 'assistant' && !m.taskId
  const items = () => [
    ...(m.taskId ? [...taskItems(conv, m), '-'] : []),
    answer && m.text && 'speechSynthesis' in window && { text: speechSynthesis.speaking ? 'Stop reading' : 'Read aloud', icon: 'speaker', run: () => readAloud(m.text, bar.lastChild) },
    answer && last && m.text && { text: 'Continue generating', icon: 'play', disabled: netless, hint: netless ? 'Needs internet' : '', run: () => continueReply(conv, m) },
    answer && !conv.temporary && { text: m.saved ? 'Remove from saved answers' : 'Save this answer', icon: 'library', run: () => { m.saved = !m.saved; state.store.save(); say(m.saved ? 'Saved. It is in Files, Saved answers.' : 'Removed from saved answers'); rerender(conv, m) } },
    { text: 'Branch from here', icon: 'branch', run: () => { const b = state.store.branch(conv.id, m.id); say('Branch created'); go(`#/${b.mode}/${b.id}`) } },
    conv.mode !== 'control' && flagOn('control') && { text: 'Do this on my computer', icon: 'control', hint: 'Turn this chat into an OCADE Control task', run: () => toControl(conv, m) },
    m.role === 'assistant' && m.text && '-',
    m.role === 'assistant' && m.text && { text: 'Download as Markdown', icon: 'download', run: () => download(slug(conv.title) + '.md', new Blob([m.text], { type: 'text/markdown' })) },
    m.role === 'assistant' && m.text && { text: 'Download as Word', icon: 'download', run: () => download(slug(conv.title) + '.docx', docx(m.text, conv.title)) },
    m.role === 'assistant' && m.text && { text: 'Save as PDF', icon: 'download', hint: 'Opens the print dialog: choose Save as PDF', run: () => printPdf(markdown(m.text), conv.title, document.documentElement.dir || 'ltr') },
    m.files?.length && { text: 'Download attachments', icon: 'download', run: () => m.files.forEach(f => files.get(f.id).then(r => r && download(r.name, r.blob))) },
    answer && '-',
    answer && { text: m.rating === 1 ? 'Remove good rating' : 'Good response', icon: 'up', run: () => rate(conv, m, 1) },
    answer && { text: m.rating === -1 ? 'Remove bad rating' : 'Bad response', icon: 'down', run: () => rate(conv, m, -1) },
    '-',
    { text: 'Delete message', icon: 'trash', danger: true, run: () => deleteMessage(conv, m) }
  ]
  add('more', 'More actions', e => openMenu(e.currentTarget, items()), { ariaHasPopup: 'menu' })
  bar.items = items
  return bar
}
const liveTask = m => ['queued', 'running'].includes(state.tasks.get(m.taskId)?.status)
const taskReceipt = (conv, m) => speedCard(ctx, state.tasks.get(m.taskId), text => { m.undone = text; state.store.save(); rerender(conv, m) })
/** What can be done with a task: the same list in its menu, on right-click or long press, and in the command palette. */
function taskItems(conv, m) {
  const t = state.tasks.get(m.taskId)
  if (liveTask(m)) return [{ text: 'Change instructions', icon: 'edit', run: () => steerTask(t) }, { text: 'Stop task', icon: 'stop', danger: true, run: () => cancelTask(t) }]
  const { undo } = taskReceipt(conv, m)
  return [
    ['failed', 'cancelled'].includes(t?.status) && { text: 'Try again', icon: 'refresh', disabled: !navigator.onLine, run: () => retryTask(conv, m) },
    undo && !m.undone && { text: 'Undo this task', icon: 'history', run: () => undo.click() },
    t?.goal && { text: 'Save as a job', icon: 'refresh', run: () => saveRecipe(t.goal) }
  ].filter(Boolean)
}
/** The palette's own lines for a chat on screen: the tools of the next message, then the newest task's actions. */
function screenCommands() {
  if (!(state.route?.view in MODES)) return []
  const m = state.conv?.messages.findLast(x => x.taskId)
  return [...($('#chat-view').hidden ? [] : chatOptions().filter(i => i && i.run)), ...(m ? taskItems(state.conv, m) : [])].map(i => [i.text, i.run, i.icon])
}
/** Branches a chat into OCADE Control: the task carries what was agreed in the chat, so the agent picks up
 * from there. The person reads and can edit it before sending. */
function toControl(conv, m) {
  const upto = conv.messages.slice(0, conv.messages.indexOf(m) + 1).filter(x => x.text)
  const lastAsk = [...upto].reverse().find(x => x.role === 'user')?.text || ''
  const context = upto.slice(-6).map(x => `${x.role === 'user' ? 'Me' : 'OCADE'}: ${x.text}`).join('\n\n')
  const goal = (`Do this on my computer: ${lastAsk}\n\nWhat we worked out in chat:\n` + context).slice(0, 3900)
  go('#/control')
  setTimeout(() => {
    chatBox.set(goal)
    $('#prompt').focus()
    say('Check the task, choose the device, then send.')
  }, 0)
}
async function undoMade(conv, m) {
  try {
    await takeBack(ctx, m)
    say('Taken back.')
  } catch (e) { say(e.message) }
  state.store.save()
  if (state.conv === conv) renderThread(true)
}
function rate(conv, m, value) {
  m.rating = m.rating === value ? 0 : value
  state.store.save()
  if (m.rating) say('Thanks for the feedback.')
  rerender(conv, m)
}
function readAloud(text, button) {
  if (speechSynthesis.speaking) {
    speechSynthesis.cancel()
    return
  }
  const u = spoken(text)
  u.lang = document.documentElement.lang
  button.setAttribute('aria-pressed', 'true')
  u.onend = u.onerror = () => button.setAttribute('aria-pressed', 'false')
  speechSynthesis.speak(u)
}
function deleteMessage(conv, m) {
  const at = conv.messages.indexOf(m)
  conv.messages.splice(at, 1)
  state.store.save()
  renderThread(true)
  say('Message deleted', { label: 'Undo', run: () => { conv.messages.splice(at, 0, m); state.store.save(); renderThread(true) } })
}
function editMessage(conv, m) {
  const node = $(`#messages [data-id="${m.id}"]`)
  const area = el('textarea', { value: m.text, rows: 3, ariaLabel: 'Edit message' })
  const later = conv.messages.length - 1 - conv.messages.indexOf(m)
  const box = el('div', { className: 'edit-box' }, area,
    later ? el('p', { className: 'muted', textContent: 'Sending replaces the replies below. Use Branch from here to keep them.' }) : '',
    el('div', { className: 'row end' },
      el('button', { type: 'button', className: 'btn small', textContent: 'Cancel', onclick: () => rerender(conv, m) }),
      el('button', { type: 'button', className: 'btn small primary', textContent: 'Send', onclick: async e => {
        const button = e.currentTarget
        const text = area.value.trim()
        if (!text) return
        if (needsNet(conv.mode) && !navigator.onLine) return say('You are offline. Connect to send, or use offline chat.')
        // The answer to the old wording ends first: two at once would write into the same chat.
        button.disabled = true // a second press while the old answer ends must not ask twice
        const running = state.busy.get(conv.id)
        running?.controller.abort()
        await running?.done
        m.text = text
        m.at = Date.now()
        conv.messages.splice(conv.messages.indexOf(m) + 1)
        state.store.touch(conv.id)
        renderThread()
        reply(conv)
      } })))
  area.onkeydown = e => {
    if (e.key === 'Escape') rerender(conv, m)
    if (e.key === 'Enter' && !e.shiftKey && prefs().enterSends) {
      e.preventDefault()
      box.querySelector('.primary').click()
    }
  }
  node.replaceChildren(box)
  area.focus()
}
/** The old answer is replaced only by a new one: when that fails or is stopped before a word, the old one comes back. */
async function regenerate(conv, m) {
  conv.messages.splice(conv.messages.indexOf(m))
  renderThread()
  const fresh = await reply(conv)
  if (m.state === 'error' || !m.text || (fresh.state !== 'error' && fresh.text)) return
  delete m.failed
  if (fresh.state === 'error') m.failed = fresh.error
  const at = conv.messages.indexOf(fresh)
  if (at < 0) return
  conv.messages[at] = m
  state.store.save()
  if (state.conv === conv) renderThread()
}
function continueReply(conv, m) {
  reply(conv, m)
}

// ---------- sending ----------
/** The account's memory, custom instructions and reply language, as a preface for the model. */
// Tone of voice. Each stays honest and safe: the tone changes how OCADE speaks, never what is true.
const PERSONALITIES = {
  friendly: 'Speak warmly and casually, like a helpful friend.',
  professional: 'Speak in a clear, polished, professional tone.',
  strict: 'Be strict and direct: no small talk, point out mistakes plainly.',
  romantic: 'Speak in a warm, affectionate, poetic tone, while staying respectful and appropriate.',
  debate: 'Take the role of a sharp debater: challenge my claims, argue the other side and ask for evidence, while staying civil and factual.'
}
function preface(mode) {
  const s = state.store.settings()
  const mem = state.conv?.temporary ? { enabled: false } : state.store.memory()
  const parts = []
  if (s.instructionsOn) {
    if (s.name) parts.push(`Call me ${s.name}.`)
    if (s.about) parts.push('About me: ' + s.about)
    if (s.style) parts.push('How to respond: ' + s.style)
    if (s.tone !== 'default') parts.push(`Keep answers ${s.tone}.`)
  }
  if (PERSONALITIES[s.personality]) parts.push(PERSONALITIES[s.personality])
  if (s.replyLanguage !== 'auto') parts.push('Reply in ' + s.replyLanguage + '.')
  if (mem.enabled && mem[mode] && mem.items.length) parts.push('Things to remember about me:\n' + mem.items.map(i => '- ' + i.text).join('\n'))
  // Chat memory: the topics of recent chats in this mode, so OCADE can pick up earlier threads.
  if (mem.enabled && mem.history !== false && mode !== 'control') {
    const recent = state.store.list(mode).filter(c => c.id !== state.conv?.id).slice(0, 8).map(c => c.title)
    if (recent.length) parts.push('My recent chats: ' + recent.join('; '))
  }
  return parts.length ? `[Context from my OCADE settings — use it when relevant, do not repeat it.]\n${parts.join('\n')}\n\n` : ''
}
const withFiles = m => (m.context ? m.text + '\n\n' + m.context : m.text) + placeOf(m)
// After /compact, only the messages since the summary are sent; the summary stands in for the rest.
const liveMessages = conv => conv.messages.slice(conv.compactAt || 0)

// Context: a rough token count (4 characters a token) against the model's window. Only the last 30 turns are
// ever sent, so long chats stay cheap; the meter says when a /compact would help.
const CONTEXT = { 'gemini': 1_048_576, 'gpt-5': 400_000, 'gpt-4': 128_000, 'o3': 200_000, 'o4': 200_000, 'claude': 200_000, 'grok': 256_000,
  'deepseek': 128_000, 'mistral': 128_000, 'llama': 128_000, 'qwen': 128_000 }
function contextWindow() {
  const id = String(state.site?.models?.choices?.find?.(c => c.id === prefs().model)?.model || state.site?.models?.default || 'gemini').toLowerCase()
  return Object.entries(CONTEXT).find(([k]) => id.includes(k))?.[1] || 128_000
}
function contextUsed(conv) {
  if (!conv) return 0
  const chars = (conv.summary?.length || 0) + liveMessages(conv).slice(-30).reduce((n, x) => n + (x.text?.length || 0) + (x.context?.length || 0), 0)
  return Math.min(100, Math.round((chars / 4 / contextWindow()) * 100))
}
function renderContext() {
  const pct = contextUsed(state.conv)
  const node = $('#context')
  node.hidden = !state.conv || state.mode === 'control' || pct < 70 // shown when shortening the chat would help
  node.textContent = pct < 1 ? '' : pct + '%'
  node.title = `Context used: about ${pct}% of the model's window. Type /compact to summarise.`
  node.style.setProperty('--p', pct)
  node.classList.toggle('hot', pct >= 70)
}
async function compact(conv = state.conv) {
  if (!conv || conv.mode !== 'online') return say('Compact works in online chats with some history.')
  const past = liveMessages(conv).filter(x => x.text)
  if (past.length < 4) return say('This chat is short. Nothing to compact yet.')
  say('Compacting…')
  try {
    const text = past.map(x => `${x.role === 'user' ? 'Me' : 'You'}: ${withFiles(x)}`).join('\n\n').slice(-120_000)
    const { text: summary } = await api('chat', { messages: [{ role: 'user', text: 'Summarise this conversation for yourself in under 250 words: the goals, facts, decisions and open questions, so we can continue without the full history. Reply with the summary only.\n\n' + (conv.summary ? 'Earlier summary: ' + conv.summary + '\n\n' : '') + text }], model: prefs().model })
    conv.summary = summary
    conv.compactAt = conv.messages.length
    state.store.touch(conv.id)
    renderContext()
    say('Chat compacted. Earlier messages stay visible; OCADE now works from a summary of them.')
  } catch (e) {
    say(ERRORS[e.message]?.() || 'The chat could not be compacted. Try again.')
  }
}

/** Shows what a plugin is about to do inside the answer, and resolves to true (allow) or false. */
function approval(conv, m, actions, signal) {
  return new Promise((resolve, reject) => {
    const done = allow => {
      signal.removeEventListener('abort', stop)
      delete m.approve
      m.activity = allow ? 'Working in ' + actions[0].server : 'Thinking'
      rerender(conv, m)
      resolve(allow)
    }
    const stop = () => {
      delete m.approve
      reject(new DOMException('Stopped', 'AbortError'))
    }
    signal.addEventListener('abort', stop, { once: true })
    // Kept off the stored conversation: a reload ends the wait, so nothing can be allowed later by accident.
    Object.defineProperty(m, 'approve', { value: { actions, done }, configurable: true, enumerable: false })
    rerender(conv, m)
    scrollToEnd()
  })
}
function approvalCard({ actions, done }) {
  return el('div', { className: 'approve', role: 'group', ariaLabel: 'Permission needed' },
    ...actions.map(a => el('div', {}, el('strong', { textContent: `${a.server} wants to: ${a.title}` }), a.args !== '{}' ? el('pre', { textContent: a.args }) : '')),
    el('div', { className: 'row' }, el('button', { type: 'button', className: 'btn small primary', textContent: 'Allow', onclick: () => done(true) }),
      el('button', { type: 'button', className: 'btn small', textContent: 'Don\'t allow', onclick: () => done(false) })))
}

async function send(text) {
  const mode = state.mode
  if (state.busy.has(state.conv?.id) || state.storing) return
  if (needsNet(mode) && !navigator.onLine) return say(mode === 'control' ? 'You are offline. OCADE Control needs the internet.' : 'You are offline. Switch to offline chat to keep going.')
  if (mode === 'offline' && !state.offlineReady) return say('Download the offline model first.')
  const brought = chatBox.files()
  const along = brought.filter(a => a.thing).map(a => a.thing) // things that are saved already
  const attached = brought.filter(a => !a.thing)
  if (mode === 'online' && attached.filter(a => a.kind === 'pdf' || a.kind === 'image').reduce((n, a) => n + a.file.size, 0) > LIMITS.binaryTotal)
    return say('PDFs and pictures in one message can total 12 MB. Send fewer at a time.')
  if (mode === 'control') return sendTask(text)
  const from = draftKey()
  const temporary = isTemporary()
  let conv = state.conv
  let stored = []
  if (attached.length) {
    state.storing = true // storing takes a moment: a second Enter must not send the message again
    try {
      stored = await Promise.all(attached.map(a => files.add(state.account.id, a.file, temporary ? 'temporary' : 'chat')))
    } catch {
      return say('This browser has no room for the attached files. Your message is still here. Delete old files on the Files page and send again.')
    } finally {
      state.storing = false
    }
  }
  // Another chat may have been opened meanwhile; the message still goes to the chat it was written in.
  const here = state.conv === conv && state.route.view === mode
  if (!conv) {
    conv = state.store.create(mode, temporary ? { temporary: true } : {})
    if (here) {
      state.conv = conv
      history.replaceState(null, '', `#/${mode}/${conv.id}`)
    }
  }
  const message = { id: crypto.randomUUID(), role: 'user', text: text || (brought.length ? 'Describe the attached file.' : ''), at: Date.now() }
  if (mode === 'online' && state.make) message.make = state.make
  if (along.length) message.with = along
  state.make = null
  if (attached.length) {
    message.files = stored.map((r, i) => ({ id: r.id, name: r.name, type: attached[i].type, size: r.size, kind: attached[i].kind }))
    // One message carries 60,000 characters of files. Short files go whole; long ones share what is left.
    const texts = attached.filter(a => a.text != null)
    let left = 60_000
    const room = new Map([...texts].sort((a, b) => a.text.length - b.text.length).map((a, i) => {
      const part = Math.min(a.text.length, Math.floor(left / (texts.length - i)))
      left -= part
      return [a, part]
    }))
    const cut = texts.filter(a => room.get(a) < a.text.length)
    if (texts.length) message.context = texts.map(a => `[Attached file: ${a.file.name}${cut.includes(a) ? ', only its beginning' : ''}]\n\`\`\`\n${a.text.slice(0, room.get(a))}\n\`\`\``).join('\n\n')
    if (cut.length) say(`Too long for one message: only the beginning of ${cut.map(a => a.file.name).join(', ')} was sent.`)
  }
  conv.messages.push(message)
  if (conv.titleAuto && state.store.settings().autoTitle && conv.messages.filter(m => m.role === 'user').length === 1) conv.title = autoTitle(message.text)
  state.store.touch(conv.id)
  if (here) {
    chatBox.sent(from, brought)
    pinned = true // the sent message is what the person wants to see
    openConversation(conv)
  } else {
    chatBox.remove(brought)
    state.store.setDraft(from, '')
  }
  renderHistory()
  if (mode === 'online') await addPlace(message)
  // Asking for the place can take a while; a message sent meanwhile, or Retry, may have brought the answer already.
  if (!state.busy.has(conv.id) && conv.messages.at(-1)?.role === 'user') reply(conv)
}

/** Writes the next assistant message, or extends `cont` when continuing a cut-off answer. */
async function reply(conv, cont) {
  const m = cont || { id: crypto.randomUUID(), role: 'assistant', text: '', at: Date.now() }
  if (!cont) conv.messages.push(m)
  delete m.state
  const controller = new AbortController()
  let ended
  state.busy.set(conv.id, { messageId: m.id, controller, done: new Promise(resolve => { ended = resolve }) })
  if (!cont && conv.messages.length > 1) rerender(conv, conv.messages.at(-2)) // no longer unanswered: its Retry goes
  rerender(conv, m)
  updateComposer()
  renderHistory()
  scrollToEnd()
  const before = m.text
  const want = conv.mode === 'online' && !cont ? wanted(conv) : null
  if (want) for (const key of ['made', 'did', 'notes']) delete m[key]
  // An answer can take a while. Then the line says that it is still at work, and that it can be stopped.
  const slow = setTimeout(() => { if (!want && !m.text && !m.approve) { m.activity = `Still ${prefs().webSearch === true ? 'searching the web' : 'thinking'}. You can stop at any time.`; rerender(conv, m) } }, 10_000)
  const history = liveMessages(conv).filter(x => x !== m || cont).filter(x => x.state !== 'error' && (x.text || x.context))
  const prefix = preface(conv.mode) + (conv.summary ? `Summary of our earlier conversation:\n${conv.summary}\n\n` : '')
  const turns = history.map((x, i) => ({ role: x.role, text: (i === 0 ? prefix : '') + withFiles(x) }))
  // The newest message's PDFs and pictures travel with it; earlier ones were already read.
  const lastFiles = !want && !cont && conv.mode === 'online' && [...history].reverse().find(x => x.role === 'user')
  if (lastFiles?.files?.some(f => f.kind === 'pdf' || f.kind === 'image')) {
    const turn = turns[history.indexOf(lastFiles)]
    turn.files = (await Promise.all(lastFiles.files.filter(f => f.kind === 'pdf' || f.kind === 'image').map(async f => {
      const record = await files.get(f.id)
      return record && { name: f.name, type: f.type, data: await base64(record.blob) }
    }))).filter(Boolean)
  }
  if (cont) turns.push({ role: 'user', text: 'Continue exactly where your last answer stopped. Do not repeat anything.' })
  try {
    if (want) {
      await make(ctx, conv, m, want, controller.signal, (text, done, kind) => {
        // The card of the finished thing stands there while it is being made, as soon as it is clear what it will be.
        if (kind && MAKES[kind] && !waits.has(m.id)) {
          waits.set(m.id, resultWait(ctx, { kind, title: MAKES[kind].title, stop: () => controller.abort() }))
          rerender(conv, m)
        }
        const card = waits.get(m.id)
        if (card) return card.step(text.replace(/…$/, ''), done)
        m.activity = text.replace(/…$/, '')
        rerender(conv, m)
      })
      delete m.activity
      refreshUsage()
    } else if (conv.mode === 'online') {
      const search = prefs().webSearch === true
      if (search) m.activity = 'Searching the web'
      const ask = { messages: turns.slice(-30), model: prefs().model, search, memory: !conv.temporary && state.store.memory().enabled && state.store.memory().account !== false }
      const answered = body => ctx.call('chat', body, controller.signal)
      let answer = await answered(ask)
      // A plugin wants to change something: the chat waits here until the person decides.
      while (answer.approve) {
        const allow = await approval(conv, m, answer.approve, controller.signal)
        answer = await answered({ ...ask, resume: answer.resume, allow })
      }
      const { text, activity, sources } = answer
      if (activity?.length) m.activity = activity.join(' · ')
      if (sources?.length) m.sources = sources
      m.text = cont ? before + text : text || '(No answer)'
      refreshUsage()
    } else {
      const lastUser = [...history].reverse().find(x => x.role === 'user')
      const img = lastUser?.files?.find(f => f.type.startsWith('image/'))
      const image = img && !cont ? await (await files.get(img.id))?.blob.arrayBuffer() : null
      let painted = 0
      const answer = await offline.ask(turns.slice(-12), image, t => {
        m.text = cont ? before + t : t
        if (performance.now() - painted > 80) {
          painted = performance.now()
          rerender(conv, m)
          scrollToEnd()
        }
      }, controller.signal)
      m.text = cont ? before + answer : answer || '(No answer)'
    }
    m.at = Date.now()
  } catch (error) {
    if (error.name === 'AbortError') {
      m.state = 'stopped'
      m.text ||= ''
    } else {
      m.state = 'error'
      m.limit = error.message !== 'rate_limited' && (error.status === 429 || error.message === 'chat_limit')
      m.error = conv.mode === 'offline' ? 'The offline model stopped: ' + error.message : error.final || error.plain ? error.message : ctx.problem(error)
      if (error.made?.length) { // what was finished before it failed stays, and can be taken back
        m.made = error.made.map(({ kind, name, ref }) => ({ kind, name, ref }))
        m.did = error.did.map(d => ({ name: d.action.name, undo: d.undo }))
      }
    }
  } finally {
    clearTimeout(slow)
    waits.delete(m.id)
    state.busy.delete(conv.id)
    state.store.touch(conv.id)
    rerender(conv, m)
    updateComposer()
    renderHistory()
    scrollToEnd()
    if (state.talk && m.text && m.state !== 'error') speakThenListen(m.text)
    else if (prefs().autoRead && m.text && m.state !== 'error' && 'speechSynthesis' in globalThis) speechSynthesis.speak(spoken(m.text))
    ended()
  }
  return m
}
function stop() {
  state.busy.get(state.conv?.id)?.controller.abort()
}

// ---------- OCADE Control ----------
const STATUS = { queued: ['Waiting for device', 'run'], running: ['Working', 'run'], done: ['Done', 'ok'], failed: ['Failed', 'bad'], cancelled: ['Stopped', ''] }
const taskSummary = t => (t ? t.result || STATUS[t.status]?.[0] || '' : '')
/** The Send button turns into a spinner at once, and until the server has the task nothing sends it a second time. */
function sending(on) {
  state.sending = on
  updateComposer()
}
/** `again`: the app limit of the task that is repeated; without it, the apps picked in the message box. */
async function sendTask(goal, typed = $('#prompt').value, again) {
  if (state.sending) return
  sending(true)
  try {
    await startTask(goal, typed, again)
  } finally {
    sending(false)
  }
}
async function startTask(goal, typed, again) {
  const deviceId = $('#device').value
  const target = state.devices.find(d => d.id === deviceId)
  if (!goal) return say('Describe what the device should do.')
  if (goal.length > 4000) return say(`A task can have up to 4,000 characters. This one has ${goal.length.toLocaleString()}. Shorten it and send again.`)
  if (deviceId === ALL) {
    if (mentions.scope()) return say('A task that may use only some apps works on one device. Choose the device, or remove the apps.')
    const blocked = new Set(state.store.settings().blocked)
    const phone = state.devices.find(d => ctx.deviceIsPhone(d) && !blocked.has(d.id))
    if (phone && state.store.settings().confirmPhone &&
      !(await ask({ title: 'Send this task to ' + phone.name + ' too?', text: 'OCADE will tap and type on the phone until the task is done or you stop it.', ok: 'Send task' }))) return
    return sendToAll(goal, typed)
  }
  if (!target) { // the task stays in the box while the device is connected; Send works again meanwhile
    chatBox.set($('#prompt').value)
    ctx.pair()
    return
  }
  if (ctx.deviceIsPhone(target) && state.store.settings().confirmPhone &&
    !(await ask({ title: 'Send this task to ' + target.name + '?', text: 'OCADE will tap and type on the phone until the task is done or you stop it.', ok: 'Send task' }))) return
  const from = draftKey()
  let conv = state.conv
  if (!conv) {
    conv = state.store.create('control', { deviceId })
    state.conv = conv
    history.replaceState(null, '', `#/control/${conv.id}`)
  }
  const team = $('#team').getAttribute('aria-pressed') === 'true' && !ctx.deviceIsPhone(target)
  const scope = again === undefined ? mentions.scope() : again
  if (scope && prefs().race && !ctx.deviceIsPhone(target)) say('Two ways at once needs the whole computer, so it is off for this task.')
  const race = prefs().race && !scope && !team && !ctx.deviceIsPhone(target)
  const { data, error } = await sb.from('ocade_app_tasks').insert({ goal, device_id: deviceId, user_id: state.session.user.id, ...(prefs().permission && prefs().permission !== 'auto' ? { permission: prefs().permission } : {}), ...(scope ? { scope } : {}), ...(race ? { scope: ['do:race'] } : {}), ...(team ? { team } : {}), ...(prefs().maxCalls ? { max_calls: prefs().maxCalls } : {}), ...(prefs().background ? { background: true } : {}) }).select('id,goal,status,log,result,created_at,updated_at,device_id,usage,scope').single()
  if (error) return say(/task_limit/.test(error.message) ? `You've used 100% of OCADE Control for this window. It resets at ${resetAt()}.`
    : /control_disabled/.test(error.message) ? 'OCADE Control is turned off right now.' : 'The task could not be sent. Check your connection and try again.')
  refreshUsage()
  const here = state.route.view === 'control' && state.conv?.id === conv.id
  conv = state.store.get(conv.id) || conv
  if (again === undefined) {
    if (here) mentions.reset()
    state.store.setDraft('apps.' + from, '')
  }
  state.tasks.set(data.id, data)
  conv.messages.push({ id: crypto.randomUUID(), role: 'user', text: goal, at: Date.now() }, { id: crypto.randomUUID(), role: 'assistant', text: '', taskId: data.id, deviceId, at: Date.now() })
  if (conv.titleAuto) conv.title = autoTitle(goal)
  state.store.touch(conv.id)
  taskSent(conv, from, typed, here)
}
/** Shows the chat of a task that was just sent, unless the person went elsewhere meanwhile. What they typed since stays. */
function taskSent(conv, from, typed, here) {
  const now = $('#prompt').value
  if (here) chatBox.sent(from)
  else state.store.setDraft(from, '')
  state.store.setDraft(conv.id, here && now !== typed ? now : '')
  renderHistory()
  if (!here) return
  pinned = true
  openConversation(conv)
  scrollToEnd()
  offerNotify()
}
/** Asked once, when it first helps: a task is running and the person could do something else meanwhile. */
function offerNotify() {
  if (globalThis.Notification?.permission !== 'default' || prefs().notify || localStorage.getItem('ocade.notifyAsked')) return
  localStorage.setItem('ocade.notifyAsked', '1')
  say('OCADE is working. You can do something else meanwhile.', { label: 'Tell me when it is done', run: async () => {
    if ((await Notification.requestPermission()) === 'granted') setPref('notify', true)
  } })
}
/** One task on the computer and phones together: the server splits it, and each device starts when it can. */
async function sendToAll(goal, typed) {
  const from = draftKey()
  const before = state.conv
  const blocked = new Set(state.store.settings().blocked)
  let r
  try {
    r = await api('group', { goal, devices: state.devices.filter(d => !blocked.has(d.id)).map(d => d.id).slice(0, 6), permission: prefs().permission, max_calls: prefs().maxCalls, background: prefs().background === true })
  } catch (e) {
    return say(ERRORS[e.message]?.() || 'The task could not be split between your devices. Try again, or choose one device.')
  }
  refreshUsage()
  // Splitting the work takes seconds: the tasks belong to the chat they were sent from, not to the one open now.
  const here = state.route.view === 'control' && state.conv?.id === before?.id
  const conv = (before && state.store.get(before.id)) || state.store.create('control', { deviceId: ALL })
  if (here) {
    state.conv = conv
    history.replaceState(null, '', `#/control/${conv.id}`)
  }
  conv.messages.push({ id: crypto.randomUUID(), role: 'user', text: goal, at: Date.now() })
  for (const t of r.tasks) {
    state.tasks.set(t.id, t)
    conv.messages.push({ id: crypto.randomUUID(), role: 'assistant', text: '', taskId: t.id, deviceId: t.device_id, part: t.goal, at: Date.now() })
  }
  if (conv.titleAuto) conv.title = autoTitle(goal)
  state.store.touch(conv.id)
  taskSent(conv, from, typed, here)
}
/** The panic button: every task on every device, from anywhere in the app or the Stop shortcut. */
async function stopEverything() {
  if (location.hash.startsWith('#/stop')) history.replaceState(null, '', '#/control')
  const { data, error } = await sb.rpc('ocade_app_stop_all')
  say(error ? 'Could not reach OCADE. Press Ctrl+Alt+Q on the computer, or Stop in the OCADE bubble on the phone.' : data ? `Stopped ${data} ${data === 1 ? 'task' : 'tasks'} on all your devices.` : 'Nothing was running.')
  if (state.store) route()
  loadTasks()
}
/** "Share to OCADE" from another app: what was shared is waiting in this browser's cache (sw.js). */
async function takeShare() {
  history.replaceState(null, '', '#/online')
  route()
  const inbox = await caches.open('share-inbox')
  const note = await (await inbox.match('/share-inbox/text'))?.json()
  if (!note) return
  if (note.text) {
    chatBox.set(note.text)
  }
  const list = await Promise.all(note.files.map(async (f, i) => new File([await (await inbox.match('/share-inbox/' + i)).blob()], f.name, { type: f.type })))
  await caches.delete('share-inbox')
  if (list.length) await chatBox.attach(list)
  $('#prompt').focus()
}
/** A pressed notification opens the chat the task belongs to, and its question when it has one. */
async function openTask(id) {
  const conv = state.store.list('control').find(c => c.messages.some(m => m.taskId === id))
  go(conv ? `#/control/${conv.id}` : '#/control')
  await loadTasks()
  const t = state.tasks.get(id)
  if (t?.form && !t.answers) reopenFormPanel(ctx, t)
}
navigator.serviceWorker?.addEventListener('message', e => e.data?.open?.startsWith('/app#/') && go(e.data.open.slice(4)))
/** A running task is one quiet line that keeps changing, as in ChatGPT and Claude; the result replaces it. */
function taskCard(conv, m) {
  const t = state.tasks.get(m.taskId)
  const dev = state.devices.find(d => d.id === m.deviceId)
  const status = t?.status || (m.text ? 'done' : 'queued')
  const live = ['queued', 'running'].includes(status)
  const box = el('div', { className: 'task' })
  box.dataset.status = status
  // Which device, when there is more than one to look at.
  if (m.part || (dev && state.devices.length > 1)) box.append(el('p', { className: 'task-part' }, el('strong', { textContent: dev?.name || 'Device' }), ...(m.part ? [' ', m.part] : [])))
  if (live) {
    const offline = status === 'queued' && dev && !ctx.deviceOnline(dev)
    const asks = t?.form && !t.answers
    const stopping = stoppingTasks.has(m.taskId)
    const line = stopping ? 'Stopping' : asks ? 'Waiting for your answer' : offline ? `Waiting for ${dev.name} to come online`
      : status === 'queued' ? `Reaching ${dev?.name || 'your device'}` : t?.log?.at(-1)?.note || t?.log?.at(-1)?.action || 'Starting'
    box.append(liveLine(line), ...swarmLanes(t),
      el('div', { className: 'task-controls' },
        asks ? uiButton(ASKS[t.form.kind] || 'Fill in details', () => reopenFormPanel(ctx, state.tasks.get(t.id)), 'btn small primary') : '',
        uiButton('Stop', () => cancelTask(t), 'btn small danger', { disabled: stopping || !t }),
        t && !asks ? uiButton('Change instructions', () => steerTask(t), 'btn small', { title: 'Change what OCADE is doing without stopping it', disabled: stopping }) : ''))
    return box
  }
  // The newest task shows its receipt and buttons; older ones keep them one press away, so a long history stays readable.
  const newest = !conv.messages.slice(conv.messages.indexOf(m)).some(x => x.role === 'user')
  const [glyph, label, tone] = m.undone ? ['history', 'Undone', ''] : ENDED[status]
  const result = m.undone || t?.result || m.text // after Undo: what was put back
  box.append(el('p', { className: 'task-state ' + tone }, icon(glyph, 16), ui('strong', label)))
  if (result && result !== STATUS[status][0]) box.append(el('div', { className: 'body' }, markdown(result, (code, b) => copy(code, b))))
  const { receipt, undo, note } = taskReceipt(conv, m)
  const actions = [
    newest && ['failed', 'cancelled'].includes(status) ? uiButton('Try again', () => retryTask(conv, m), 'btn small primary', { disabled: !navigator.onLine }) : '',
    undo].filter(Boolean) // the rest is in the task's menu
  const row = actions.length ? [el('div', { className: 'task-controls' }, ...actions)] : []
  const facts = [receipt, ...row, note]
  const steps = t?.log?.length ? el('div', { className: 'activity-lines' }, ...t.log.slice(-60).map(s => el('p', { className: s.ok === false ? 'fail' : '', textContent: s.note || s.action }))) : ''
  // A task that did not finish offers the way on first; its numbers are not what the person needs.
  const [open, closed] = m.undone ? [[], [steps]] : !newest ? [[], [steps, ...facts]] : status === 'done' ? [facts, [steps]] : [[...row, note], [steps, receipt]]
  box.append(...open.filter(Boolean))
  if (closed.some(Boolean)) box.append(el('details', { className: 'activity' }, ui('summary', 'What OCADE did'), ...closed))
  return box
}
const ENDED = { done: ['check', 'Done', 'ok'], failed: ['alert', 'Could not finish', 'bad'], cancelled: ['stop', 'Stopped', ''] }
const ASKS = { approve: 'Answer', preview: 'Check steps', hand_over: 'See what to do' }
const stoppingTasks = new Set()
// Messages are never translated; these fixed words inside a task are.
const ui = (tag, textContent, props) => {
  const n = el(tag, { textContent, ...props })
  n.dataset.ui = ''
  return n
}
const uiButton = (text, onclick, className, props) => ui('button', text, { type: 'button', className, onclick, ...props })
/** Steer a running task (as in OpenAI's Skydive): the agent reads the new instructions at its next step. */
async function steerTask(t) {
  const text = await ask({ title: 'Change instructions', text: 'OCADE keeps working and follows this from its next step.', input: 'What should change?', ok: 'Send' })
  if (!text) return
  const { data, error } = await sb.rpc('ocade_app_steer', { p_task: t.id, p_text: text })
  say(error ? 'The new instructions could not be sent. Check your connection and try again.' : !data ? 'The task has already finished.' : 'Sent. OCADE is adjusting.')
}
/** The agents bar: while any task runs, a small panel on every page says how many agents are working and how
 * far each task has come, so the person can do something else meanwhile. Minimised, it is one pill. */
let barDrawn = ''
function renderAgentsBar() {
  const host = $('#agents')
  const running = [...state.tasks.values()].filter(t => ['queued', 'running'].includes(t.status))
  // Redrawn only when something it shows changed, so a button the person is about to press never moves.
  // On the Control chat that already shows a running task in full, the bar stays a pill so nothing is covered.
  const shown = state.route?.view === 'control' && state.conv?.messages.some(m => running.some(t => t.id === m.taskId))
  const small = prefs().agentsBarMin || shown
  const drawn = JSON.stringify([small, running.map(t => [t.id, t.status, t.log?.length])])
  if (drawn === barDrawn) return
  barDrawn = drawn
  if (!state.account || !running.length) return host.replaceChildren()
  const agents = running.reduce((n, t) => n + progress(t).agents, 0)
  if (shown && agents === 1) return host.replaceChildren() // the task itself already says it
  const title = `${agents} ${agents === 1 ? 'agent' : 'agents'} working`
  if (small) {
    const pill = el('button', { type: 'button', className: 'agents-pill', ariaExpanded: 'false', title: 'Show the agents bar',
      onclick: () => { if (shown) return $('#messages .task')?.scrollIntoView({ block: 'center', behavior: glide() }); setPref('agentsBarMin', false); renderAgentsBar(); $('.agents-bar button')?.focus() } }, el('span', { className: 'agents-pulse', ariaHidden: 'true' }), title)
    return host.replaceChildren(pill)
  }
  const open = t => {
    const conv = state.store.list('control').find(c => c.messages.some(m => m.taskId === t.id))
    go(conv ? `#/control/${conv.id}` : '#/control')
  }
  const task = t => {
    const p = progress(t)
    const meter = el('div', { className: 'agents-meter' + (p.total ? '' : ' busy'), role: 'progressbar', ariaLabel: 'Progress' }, el('i'))
    if (p.total) {
      meter.firstChild.style.width = Math.round((p.done / p.total) * 100) + '%'
      for (const [k, v] of [['aria-valuemin', 0], ['aria-valuemax', p.total], ['aria-valuenow', p.done]]) meter.setAttribute(k, String(v))
    }
    const dots = el('div', { className: 'agents-dots', ariaHidden: 'true' }, ...swarmSteps(t).map(([role]) => {
      const dot = el('span', { title: role })
      dot.style.background = SWARM[role]
      return dot
    }))
    const last = t.log?.at(-1)?.note || (t.status === 'queued' ? 'Waiting for the device' : 'Starting')
    return el('div', { className: 'agents-task' },
      el('p', {}, el('strong', { textContent: t.goal.slice(0, 80) })),
      meter,
      el('small', { textContent: p.total ? `${p.done} of ${p.total} parts done · ${last}` : last }),
      dots,
      el('div', { className: 'row' },
        el('button', { type: 'button', className: 'btn small', textContent: 'Open task', onclick: () => open(t) }),
        // Error prevention (law 35): stopping is confirmed; the agents halt where they are.
        el('button', { type: 'button', className: 'btn small', textContent: 'Stop task', onclick: async () => {
          if (await ask({ title: 'Stop this task?', text: 'Every agent on it stops where it is. Finished parts stay done.', ok: 'Stop task', danger: true })) cancelTask(t)
        } })))
  }
  const bar = el('section', { className: 'agents-bar', ariaLabel: 'OCADE is controlling your devices' },
    el('header', {}, el('span', { className: 'agents-pulse', ariaHidden: 'true' }), el('strong', { textContent: title }),
      iconButton('expand', 'Minimise the agents bar', () => { setPref('agentsBarMin', true); renderAgentsBar(); $('.agents-pill').focus() })),
    ...running.slice(0, 3).map(task),
    // No question first: this is the emergency stop.
    el('button', { type: 'button', className: 'btn danger solid stop-all', textContent: 'Stop everything', onclick: stopEverything }))
  host.replaceChildren(bar)
}
/** The shimmering one-line status: the text sweeps like a watermark and fades when it changes. */
export function liveLine(text) {
  return el('p', { className: 'live-line', role: 'status', ariaLive: 'polite' }, el('span', { textContent: text }))
}
async function cancelTask(t) {
  if (!t) return
  const redraw = () => {
    const m = state.conv?.messages.find(x => x.taskId === t.id)
    if (m) rerender(state.conv, m)
  }
  stoppingTasks.add(t.id)
  redraw()
  const { error } = await sb.rpc('ocade_app_cancel_task', { p_task: t.id })
  if (error) {
    stoppingTasks.delete(t.id)
    redraw()
  }
  if (error) return say('Could not stop the task. Check your connection.')
  say('Task stopped.')
  loadTasks()
}
function retryTask(conv, m) {
  const goal = m.part || state.tasks.get(m.taskId)?.goal || conv.messages[conv.messages.indexOf(m) - 1]?.text // a part of a shared task repeats itself
  if (!goal) return
  $('#device').value = m.deviceId
  // The same limit as before: a task that might use one app only must not get the whole computer the second time.
  const apps = (state.tasks.get(m.taskId)?.scope || []).filter(x => !x.startsWith('do:'))
  sendTask(goal, '', apps.length ? apps : null) // the message box may hold the start of another task
}
const ALL = 'all'
function renderDeviceSelect() {
  const select = $('#device')
  const blocked = new Set(state.store.settings().blocked)
  const usable = state.devices.filter(d => !blocked.has(d.id))
  const none = state.devicesRead && !state.devices.length
  select.hidden = $('#perm').hidden = none
  // Without an earlier choice, a device that is on comes first.
  const keep = select.value || state.conv?.deviceId || localStorage.getItem('ocade.lastDevice') || usable.find(ctx.deviceOnline)?.id
  // Redrawn only when something changed: an open list must not close every few seconds.
  const drawn = JSON.stringify([state.devicesRead, usable.map(d => [d.id, d.name, ctx.deviceOnline(d)])])
  if (select.dataset.drawn !== drawn) select.replaceChildren(...(usable.length ? usable.map(d => el('option', { value: d.id, textContent: `${d.name} · ${ctx.deviceOnline(d) ? 'connected' : 'not connected'}` })) : [el('option', { value: '', textContent: state.devicesRead ? 'No device connected' : 'Finding your devices…' })]),
    usable.length > 1 ? el('option', { value: ALL, textContent: 'All my devices together' }) : '')
  select.dataset.drawn = drawn
  if (usable.some(d => d.id === keep) || (keep === ALL && usable.length > 1)) select.value = keep
}
$('#device').onchange = () => {
  localStorage.setItem('ocade.lastDevice', $('#device').value)
  renderEmpty()
}

// Pages opened straight from a link wait for the first device list instead of claiming that there is none.
let firstDevices
ctx.knowDevices = () => (state.devicesRead ? Promise.resolve() : firstDevices ??= loadDevices().then(() => { if (!state.devicesRead) throw new Error('no answer') }).finally(() => { firstDevices = null }))
async function loadDevices() {
  const { data, error } = await sb.from('ocade_app_devices').select('id,name,platform,last_seen,created_at,apps,state').is('revoked_at', null).order('created_at')
  const shows = () => JSON.stringify([state.devicesRead, state.devices.map(d => [d.id, d.name, ctx.deviceOnline(d)])])
  const before = state.devicesShown
  state.devicesFailed = Boolean(error)
  if (error) {
    state.devicesRead ||= false
    if (!state.devices.length && ['devices', 'settings'].includes(state.route.view)) document.dispatchEvent(new CustomEvent('ocade:devices'))
  } else {
    state.devices = data || []
    state.devicesRead = true
    // The names stay in this browser, so the next visit knows them at once. What runs on the devices does not.
    try { localStorage.setItem(`ocade.v2.${state.account.id}.devices`, JSON.stringify(state.devices.map(({ id, name, platform, last_seen, created_at }) => ({ id, name, platform, last_seen, created_at })))) } catch { /* full: read again next time */ }
  }
  state.devicesShown = shows()
  if (state.route.view === 'control' && before !== state.devicesShown) {
    renderDeviceSelect()
    updateComposer() // a task typed before the devices arrived can now be sent
    if (!state.conv) renderEmpty()
  }
  if (error) return
  if (['devices', 'settings', 'skills'].includes(state.route.view)) document.dispatchEvent(new CustomEvent('ocade:devices'))
}
async function loadTasks() {
  const { data, error } = await sb.from('ocade_app_tasks').select('id,goal,status,log,result,created_at,updated_at,device_id,form,answers,scope,usage').order('created_at', { ascending: false }).limit(80)
  if (error) return // not the same as having no tasks: an open question keeps what is typed into it
  let changed = false
  renderFormPanel(ctx, data || [])
  for (const t of (data || []).filter(x => !isAction(x) || state.tasks.has(x.id))) {
    const old = state.tasks.get(t.id)
    if (old && old.status === t.status && old.log.length === t.log.length && old.result === t.result && old.form?.id === t.form?.id && Boolean(old.answers) === Boolean(t.answers)) continue
    state.tasks.set(t.id, t)
    changed = true
    if (old && ['queued', 'running'].includes(old.status) && !['queued', 'running'].includes(t.status)) taskFinished(t)
  }
  renderAgentsBar()
  if (!changed) return
  for (const conv of state.store.list('control'))
    for (const m of conv.messages) {
      const t = m.taskId && state.tasks.get(m.taskId)
      if (t && !['queued', 'running'].includes(t.status) && m.text !== (t.result || STATUS[t.status][0])) {
        m.text = t.result || STATUS[t.status][0]
        state.store.save()
      }
      if (t && state.conv?.id === conv.id) rerender(conv, m)
    }
  renderHistory()
}
function taskFinished(t) {
  if (!prefs().notify || document.visibilityState === 'visible' || globalThis.Notification?.permission !== 'granted') return
  // Phones (iPhone and Android) allow notifications only through the service worker.
  navigator.serviceWorker?.ready.then(r => r.showNotification('OCADE Control: ' + STATUS[t.status][0], { body: t.goal.slice(0, 120), icon: '/investor-assets/icon-192.png', tag: t.id, data: { task: t.id } })).catch(() => {})
}
/** The new device takes the next task; one that is already typed only needs Send. */
function deviceJoined(dev) {
  localStorage.setItem('ocade.lastDevice', dev.id)
  if (state.route.view !== 'control') return
  renderDeviceSelect()
  $('#device').value = dev.id
  if ($('#prompt').value.trim()) $('#send').focus()
}
const { pair, pairThis, approve } = connectFlow(ctx, { api, route, deviceJoined })
Object.assign(ctx, { pair, controlPhone: pairThis, approveConnect: approve })
// After the ocade:// hand-off Chrome can drop the dialog's built-in Escape (its close request needs a fresh user
// activation), so Escape always closes an open dialog here, the way people expect.
addEventListener('keydown', e => {
  const open = e.key === 'Escape' && [...document.querySelectorAll('dialog[open]:not([data-locked])')].at(-1)
  if (open && !e.defaultPrevented) {
    e.preventDefault()
    open.close()
  }
})

// ---------- model picker (online chat): the choices come from the owner dashboard, live ----------
const choices = () => (state.site.models.choices?.length ? state.site.models.choices : [{ id: 'ocade', label: 'OCADE' }])
const modelName = id => choices().find(m => m.id === id)?.label || choices()[0].label
function showModel() {
  $('#model-name').textContent = modelName(prefs().model)
}
$('#model').onclick = e => openMenu(e.currentTarget, choices().map(m =>
  ({ text: m.label, icon: (prefs().model || choices()[0].id) === m.id ? 'check' : 'spark', run: () => { setPref('model', m.id); showModel(); $('#prompt').focus() } })))
showModel()

// How freely OCADE acts on the device, as in other agents' permission modes. Saved per browser.
const PERMISSIONS = { ask: ['Ask first', 'Confirms every step that changes something'], auto: ['Auto', 'Asks only before irreversible steps'], full: ['Full access', 'Acts without asking inside the allowed apps'] }
function showPermission() {
  const id = prefs().permission || 'auto'
  $('#perm-name').textContent = PERMISSIONS[id][0]
  $('#perm').classList.toggle('usual', id === 'auto')
}
const permissionItems = () => Object.entries(PERMISSIONS).map(([id, [text, hint]]) =>
  ({ text, sub: hint, icon: (prefs().permission || 'auto') === id ? 'check' : 'shield', run: () => { setPref('permission', id); showPermission(); $('#prompt').focus() } }))
$('#perm').onclick = e => openMenu(e.currentTarget, permissionItems())
showPermission()
const mentions = mentionMenu($('#prompt'), $('#composer'), $('#scope-chips'), () => state.devices.find(d => d.id === $('#device').value)?.apps || [], () => keepScope())

// ---------- composer ----------
const draftKey = () => state.conv?.id || 'new-' + state.mode
/** The apps picked for a task belong to its draft: text that comes back without them would be free to use the whole computer. */
const keepScope = () => { if (state.mode === 'control' && state.store) state.store.setDraft('apps.' + draftKey(), mentions.picked().length ? JSON.stringify(mentions.picked()) : '') }
/** What the message box shows beside the text: only what is switched on; everything else waits behind "+". */
function drawChatBar() {
  renderContext()
  const busy = state.busy.has(state.conv?.id)
  const mode = state.mode
  const netless = needsNet(mode) && !navigator.onLine
  $('#attachments').hidden = mode === 'control' // a task takes text only; the files wait for the next chat message
  $('#prompt').disabled = mode === 'offline' && !state.offlineReady
  const kind = mode === 'control' ? 'task' : 'chat'
  $('#status').textContent = state.sending && mode === 'control' ? 'Sending…' : state.enhancing ? 'Making it clearer…' : busy ? (mode === 'offline' ? 'Thinking on this device…' : 'Thinking…')
    : netless ? 'Offline: connect to send'
      : mode !== 'offline' && usedPct(kind) >= 80 ? `${usedPct(kind)}% used · resets ${resetAt()}` : ''
  $('#prompt').placeholder = state.make ? MAKES[state.make].ask : mode === 'control' ? 'Describe a task for your device' : mode === 'offline' ? 'Message OCADE offline' : 'Message OCADE'
  $('#make').hidden = !state.make
  if (state.make) $('#make').replaceChildren(icon(MAKES[state.make].icon, 17), el('span', { textContent: MAKES[state.make].title }), icon('close', 14))
  $('#mic').hidden = !chatBox.canListen || mode === 'offline' || !flagOn('voice')
  $('#talk').hidden = !state.talk
  $('#model').hidden = mode !== 'online' || modelName(prefs().model) === choices()[0].label
  $('#perm').hidden = mode !== 'control' || (prefs().permission || 'auto') === 'auto'
  $('#team').hidden = !canTeam() || $('#team').getAttribute('aria-pressed') !== 'true'
  $('#web').hidden = mode !== 'online' || !flagOn('web_search') || prefs().webSearch !== true
  $('#temporary').hidden = mode === 'control' || !isTemporary()
}
const updateComposer = () => chatBox.update()
/** A wish from another section: a new chat makes it at once, with the files that came along. */
ctx.makeInChat = (kind, text, list) => {
  const start = () => {
    newChat('online')
    setTimeout(() => {
      state.make = kind
      chatBox.adopt(list)
      chatBox.set(text)
      chatBox.submit()
    }, 0)
  }
  start()
}
const canTeam = () => state.mode === 'control' && flagOn('swarm') && !(state.devicesRead && !state.devices.length)
const canEnhance = () => flagOn('enhance') && state.mode !== 'offline' && Boolean(state.session)
/** The settings of this chat, one press behind "+". What is switched on also shows in the message box, where one press ends it. */
function chatOptions() {
  const mode = state.mode
  return [
    { label: 'Options for this chat' },
    mode === 'online' && flagOn('web_search') && { text: 'Search the web', sub: 'Answers cite their sources', icon: 'search', checked: prefs().webSearch === true, run: () => $('#web').click() },
    canEnhance() && { text: 'Enhance prompt', sub: 'Rewrites your words clearly', icon: 'wand', keys: 'Ctrl+E', run: enhance },
    mode === 'online' && { text: 'Choose a model', sub: modelName(prefs().model), icon: 'spark', run: () => $('#model').onclick({ currentTarget: $('#plus') }) },
    mode === 'control' && { text: 'How freely OCADE acts', sub: PERMISSIONS[prefs().permission || 'auto'][0], icon: 'shield', run: () => $('#perm').onclick({ currentTarget: $('#plus') }) },
    canTeam() && { text: 'Swarm', sub: 'Up to ten agents on one goal. Uses 4 tasks of your window.', icon: 'apps', checked: $('#team').getAttribute('aria-pressed') === 'true', run: () => $('#team').click() },
    mode !== 'control' && { text: 'Temporary chat', sub: 'Not saved, no memory', icon: 'ghost', checked: isTemporary(), run: () => $('#temporary').click() },
    chatBox.canListen && 'speechSynthesis' in globalThis && mode !== 'offline' && flagOn('voice') && { text: 'Voice conversation', sub: 'Talk with OCADE hands-free', icon: 'speaker', run: () => $('#talk').click() },
    mode === 'online' && state.conv?.messages.length > 3 && { text: 'Shorten this chat', sub: 'OCADE goes on from a summary', icon: 'collapse', run: () => compact() },
    mode === 'online' && flagOn('offline_chat') && { text: 'Offline chat', sub: 'Private and on this device', icon: 'offline', run: () => switchMode('offline') },
    mode === 'offline' && { text: 'Online chat', icon: 'chat', run: () => switchMode('online') }
  ]
}
$('#plus').onclick = () => openPlus(ctx, $('#plus'), {
  files: state.mode !== 'control' && flagOn('attachments') && chatBox.pickFiles,
  makes: MAKES,
  make: state.mode === 'online' && makeNext,
  task: state.mode !== 'control' && flagOn('control') && (() => switchMode('control')),
  options: chatOptions()
})
/** The next message makes this instead of being answered. */
function makeNext(kind) {
  state.make = kind
  updateComposer()
  $('#prompt').focus()
}
$('#make').onclick = () => makeNext(null)
/** Between online, offline and Control: what was typed but not sent comes along. */
function switchMode(mode) {
  chatBox.carry('new-' + mode)
  go('#/' + mode)
}
// Temporary chat (as Claude's incognito, ChatGPT's temporary and Grok's private chats): the next chat is not
// saved and leaves memory alone. Turning it on or off starts a fresh chat in the same mode.
// Web search (as ChatGPT search, Claude's web search and Grok's DeepSearch): answers cite their sources.
$('#web').onclick = e => {
  setPref('webSearch', prefs().webSearch !== true)
  updateComposer()
  say(prefs().webSearch ? 'Web search on: answers cite their sources.' : 'Web search off.')
}
$('#temporary').onclick = () => {
  state.temporary = !isTemporary()
  say(state.temporary ? 'Temporary chat on: this chat will not be saved.' : 'Temporary chat off.')
  go('#/' + state.mode)
  renderEmpty()
  $('#prompt').focus()
}
$('#team').onclick = e => {
  e.currentTarget.setAttribute('aria-pressed', String(e.currentTarget.getAttribute('aria-pressed') !== 'true'))
  updateComposer()
}
const chatBox = mountComposer({ form: $('#composer'), box: $('#prompt'), list: $('#attachments'), picker: $('#file'), mic: $('#mic'), send: $('#send'), drop: $('#drop'), zone: $('#chat-view') }, ctx, {
  draft: { key: draftKey, get: key => state.store.draft(key), set: (key, text) => state.store?.setDraft(key, text) },
  changed: drawChatBar,
  enterSends: () => prefs().enterSends,
  busy: () => state.busy.has(state.conv?.id),
  stop,
  sending: () => state.mode === 'control' && state.sending,
  blocked: () => (needsNet(state.mode) && !navigator.onLine) || (state.mode === 'offline' && !state.offlineReady) || (state.mode === 'control' && !state.devicesRead),
  refuse: kind => (state.mode === 'control' ? 'OCADE Control tasks take text only.' : !flagOn('attachments') ? 'Attachments are turned off right now.'
    : kind === 'pdf' && state.mode === 'offline' ? 'Offline chat reads text and pictures. PDFs work in online chat.' : ''),
  send: text => {
    const cmd = parseCommand(text)
    return cmd ? runCommand(cmd) : send(text)
  }
})
$('#prompt').addEventListener('keydown', e => {
  if (e.key !== 'ArrowUp' || $('#prompt').value || !state.conv || state.mode === 'control') return
  const lastUser = [...state.conv.messages].reverse().find(m => m.role === 'user')
  if (!lastUser) return
  e.preventDefault()
  editMessage(state.conv, lastUser)
})
slashMenu($('#prompt'), $('#composer'))
const clearPrompt = () => chatBox.sent()
/** /image, /doc …: the same as choosing it in "+". Without words the choice waits in the box. */
function command(kind, arg) {
  if (state.mode === 'control') return say('That works in Online chat.')
  if (state.mode === 'offline') return say('That needs Online chat.')
  state.make = kind
  if (arg) return send(arg)
  clearPrompt()
  $('#prompt').focus()
}
const COMMAND_RUN = {
  plan: arg => send(`Before doing anything, make a clear numbered plan for this, with the steps, what each needs and the risks. Then wait for my go-ahead.\n\n${arg}`),
  goal: arg => (state.mode === 'control' ? sendTask(arg) : send(`My goal: ${arg}\nWork toward it step by step until it is done. Ask me only what you cannot find out yourself.`)),
  control: arg => { clearPrompt(); go('#/control'); setTimeout(() => { chatBox.set(arg); $('#prompt').focus() }, 0) },
  search: arg => { if (prefs().webSearch !== true) $('#web').click(); arg ? send(arg) : clearPrompt() },
  compact: () => { clearPrompt(); compact() },
  tone: arg => {
    const v = arg.toLowerCase()
    if (v !== 'default' && !PERSONALITIES[v]) return say('Tones: friendly, professional, strict, romantic, debate, default.')
    state.store.setSetting('personality', v)
    clearPrompt()
    say(`Tone: ${v}.`)
  },
  lang: arg => {
    clearPrompt()
    const want = arg.toLowerCase()
    const hit = LANGUAGES.find(([code, name]) => code === want || name.toLowerCase().includes(want))
    if (!arg || !hit) return go('#/settings/language')
    setPref('uiLang', hit[0])
    applyLanguage()
    say(`Language: ${languageName(hit[0])}.`)
  },
  image: arg => command('picture', arg),
  video: arg => command('video', arg),
  doc: arg => command('doc', arg),
  sheet: arg => command('sheet', arg),
  slides: arg => command('deck', arg),
  code: arg => command('tool', arg),
  temp: () => { clearPrompt(); $('#temporary').click() },
  new: () => { clearPrompt(); newChat() },
  help: () => { clearPrompt(); go('#/settings/shortcuts') }
}
function runCommand({ name, arg }) {
  const [, hint] = SLASH.find(([n]) => n === name)
  if (hint && !arg && ['plan', 'goal', 'tone'].includes(name)) return say(`Type /${name} followed by ${hint.split(' | ')[0]}.`)
  return COMMAND_RUN[name](arg)
}
// The hands-free voice conversation (voice.js).
const { speakThenListen } = mountVoice({ state, $, say, send: text => send(text), changed: updateComposer })

// Keep the newest message in view unless the reader scrolled up.
const scroller = $('#scroller')
// The top bar frosts once any view has scrolled, so content reads as passing under glass.
const topbar = $('.topbar')
addEventListener('scroll', event => {
  if (event.target.closest?.('.scroller, .page')) topbar.classList.toggle('scrolled', event.target.scrollTop > 4)
}, { capture: true, passive: true })
addEventListener('hashchange', () => topbar.classList.remove('scrolled'))
let pinned = true
scroller.onscroll = () => {
  pinned = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80
  $('#to-bottom').hidden = pinned
}
function scrollToEnd(onlyIfPinned = true) {
  if (onlyIfPinned && !pinned) return
  requestAnimationFrame(() => (scroller.scrollTop = scroller.scrollHeight))
}
$('#to-bottom').onclick = () => {
  pinned = true
  scroller.scrollTo({ top: scroller.scrollHeight, behavior: glide() })
}

// ---------- offline model ----------
async function refreshOffline() {
  state.offlineReady = await offline.isReady()
  drawNetGate()
  if (state.route.view === 'offline') {
    const reason = state.offlineReady ? '' : await offline.unsupportedReason()
    $('#offline-setup').hidden = state.offlineReady
    $('#offline-unsupported').hidden = !reason
    $('#offline-unsupported').textContent = reason
    $('#offline-install').hidden = Boolean(state.installing)
    $('#offline-install').disabled = !navigator.onLine || !state.session || Boolean(reason)
    $('#offline-install').textContent = !navigator.onLine ? 'Connect to the internet to download' : !state.session ? 'Sign in to download' : 'Download offline model'
    renderEmpty()
    updateComposer()
  } else $('#offline-setup').hidden = true
  return state.offlineReady
}
async function setupOffline() {
  if (state.installing) return go('#/offline')
  if (!navigator.onLine) return say('Connect to the internet once to download the offline model.')
  if (!state.session) return say('Sign in to download the offline model.')
  const controller = (state.installing = new AbortController())
  const progress = (fraction, bytes) => {
    const pct = Math.round(fraction * 100)
    $('#offline-progress .bar div').style.width = pct + '%'
    $('#offline-progress span').textContent = `${pct}%`
    document.dispatchEvent(new CustomEvent('ocade:offline-progress', { detail: { pct, bytes } }))
  }
  $('#offline-progress').hidden = false
  progress(0, 0)
  refreshOffline()
  try {
    const { data } = await sb.auth.getSession()
    await offline.install(data.session.access_token, progress, controller.signal)
    $('#offline-progress span').textContent = 'Preparing the offline engine…'
    await offline.engine()
    say('Offline chat is ready. It works without internet.')
  } catch (error) {
    const blocked = error.name === 'UnknownError' || /unknown transient reason/i.test(error.message)
    say(error.name === 'AbortError' ? 'Download paused. Start it again to continue where it stopped.'
      : blocked ? 'This window cannot store files on the device (private windows cannot). Open ocade.in in a normal window.'
        : !navigator.onLine ? 'Download paused: no internet. It continues where it stopped when you try again.'
          : 'Download stopped: ' + error.message + ' Try again to continue where it stopped.')
  } finally {
    state.installing = null
    $('#offline-progress').hidden = true
    await refreshOffline()
    document.dispatchEvent(new CustomEvent('ocade:offline-progress'))
  }
}
async function removeOffline() {
  if (!(await ask({ title: 'Remove the offline model?', text: 'Offline chat stops working until you download it again. Your offline chats are kept.', ok: 'Remove', danger: true }))) return false
  await offline.remove()
  say('Offline model removed.')
  await refreshOffline()
  return true
}
$('#offline-install').onclick = setupOffline
$('#offline-cancel').onclick = () => state.installing?.abort()

// ---------- search palette ----------
function openPalette() {
  $('#palette-input').value = ''
  paletteResults()
  $('#palette').showModal()
}
const COMMANDS = () => [
  ...screenCommands(),
  ['New online chat', () => newChat('online'), 'chat'], ['New offline chat', () => newChat('offline'), 'offline'], ['New OCADE Control task', () => newChat('control'), 'control'],
  ['Saved answers', () => go('#/library'), 'library'], ['Saved jobs', () => go('#/recipes'), 'refresh'], ['Files', () => go('#/files'), 'files'], ['Projects', () => go('#/projects'), 'folder'], ['Memory', () => go('#/settings/memory'), 'memory'],
  ['Connected devices', () => go('#/devices'), 'devices'], ['Permissions', () => go('#/permissions'), 'shield'], ['Activity log', () => go('#/activity'), 'history'], ['Time machine: undo a change', () => go('#/activity/time'), 'history'],
  ['Skills', () => go('#/skills'), 'spark'], ['When this, do that', () => go('#/skills/automations'), 'refresh'], ['Ask my PC', () => go('#/skills/files'), 'search'], ['Stop everything', stopEverything, 'stop'], ['Connect a device', () => ctx.pair(), 'devices'], ['OCADE home page', () => (location.href = '/'), 'link'], ['Invest in OCADE', () => (location.href = '/#invest'), 'chart'], ['Apps and websites', () => go('#/apps'), 'apps'],
  ['Make a picture', () => fromStudio('picture', ''), 'image'], ['Make a video', () => fromStudio('video', ''), 'play'], ['Write a document', () => fromStudio('doc', ''), 'file'],
  ['Make a spreadsheet', () => fromStudio('sheet', ''), 'grid'], ['Make slides', () => fromStudio('deck', ''), 'monitor'],
  ['Code: build an app', () => go('#/code'), 'code'], ['Study: notebook, flashcards and quizzes', () => go('#/study'), 'library'],
  ['Compact this chat', () => compact(), 'refresh'], ['Change tone of voice', () => go('#/settings/personalization'), 'speaker'],
  ['Change language', () => go('#/settings/language'), 'settings'], ['Glass theme', () => go('#/settings/appearance'), 'settings'],
  ['Read every answer aloud', () => go('#/settings/accessibility'), 'speaker'], ['Your API keys', () => go('#/settings/keys'), 'key'],
  ['Toggle sidebar', () => toggleSidebar(), 'sidebar'],
  ...SECTIONS.map(s => ['Settings: ' + s.title, () => go('#/settings/' + s.id), 'settings'])
]
// What people call things when they do not know our names for them.
const ALSO = {
  'Code: build an app': 'program website developer madee', 'Make a picture': 'image studio photo edit photoshop draw poster logo', 'Make a video': 'film clip reel content animation',
  'Write a document': 'office word business letter resume cv report', 'Make a spreadsheet': 'office excel business budget invoice table', 'Make slides': 'office powerpoint presentation deck',
  'Study: notebook, flashcards and quizzes': 'exam homework learn notes school',
  'Connect a device': 'pair computer laptop phone link add', 'Activity log': 'history', 'Change language': 'hindi translate', 'New offline chat': 'private no internet', 'Stop everything': 'cancel panic',
  'Saved jobs': 'recipe template', 'Saved answers': 'library', Memory: 'remember', 'Your API keys': 'token', 'Glass theme': 'dark light colour'
}
function paletteResults() {
  const q = $('#palette-input').value.trim().toLowerCase()
  const box = $('#palette-results')
  const option = (label, run, iconName, hint) => {
    const o = el('div', { role: 'option', ariaSelected: 'false' }, icon(iconName, 16), el('span', { textContent: label }), hint ? el('small', { textContent: hint }) : '')
    o.onclick = () => { $('#palette').close(); run() }
    return o
  }
  const convs = state.store.all().filter(c => !c.deletedAt && !c.temporary && (!q || c.title.toLowerCase().includes(q) || c.messages.some(m => m.text?.toLowerCase().includes(q))))
    .sort((a, b) => b.updated - a.updated).slice(0, q ? 30 : 8)
  const all = COMMANDS()
  const named = all.filter(([label]) => !q || label.toLowerCase().includes(q))
  const commands = [...named, ...(q ? all.filter(x => !named.includes(x) && ALSO[x[0]]?.split(' ').some(w => w.startsWith(q))) : [])].slice(0, q ? 12 : 6)
  const out = []
  if (convs.length) out.push(el('div', { className: 'group-label', textContent: q ? 'Chats' : 'Recent chats' }),
    ...convs.map(c => option(c.title, () => go(`#/${c.mode}/${c.id}`), c.mode === 'control' ? 'control' : c.mode === 'offline' ? 'offline' : 'chat', (c.archived ? 'Archived · ' : '') + MODES[c.mode])))
  if (commands.length) out.push(el('div', { className: 'group-label', textContent: 'Go to' }), ...commands.map(([label, run, i]) => option(label, run, i)))
  box.replaceChildren(...(out.length ? out : [el('p', { className: 'history-empty', textContent: 'Nothing matches. Try other words.' })]))
  box.querySelector('[role=option]')?.setAttribute('aria-selected', 'true')
}
$('#palette-input').oninput = paletteResults
$('#palette-input').onkeydown = e => {
  const options = [...$$('#palette-results [role=option]')]
  const at = options.findIndex(o => o.ariaSelected === 'true')
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const next = options[(at + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length]
    options.forEach(o => (o.ariaSelected = String(o === next)))
    next?.scrollIntoView({ block: 'nearest' })
  } else if (e.key === 'Enter') {
    e.preventDefault()
    options[at]?.click()
  }
}
$('#palette').onclick = e => e.target === $('#palette') && $('#palette').close()

// ---------- keyboard shortcuts ----------
addEventListener('keydown', e => {
  if (!state.account || $('#app').hidden || e.defaultPrevented) return // an editor on the page already used this key
  const mod = e.ctrlKey || e.metaKey
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable
  const k = e.key.toLowerCase()
  const run = fn => { e.preventDefault(); fn() }
  if (mod && !e.shiftKey && k === 'k') run(openPalette)
  else if (mod && e.shiftKey && k === 'o') run(() => newChat())
  else if (mod && e.shiftKey && k === 's') run(() => toggleSidebar())
  else if (mod && !e.shiftKey && k === 'u' && !$('#chat-view').hidden) run(() => state.mode === 'control' ? say('OCADE Control tasks take text only.') : chatBox.pickFiles())
  else if (mod && !e.shiftKey && k === 'e' && !$('#chat-view').hidden && canEnhance()) run(enhance)
  else if (mod && !e.shiftKey && k === '.' && !$('#chat-view').hidden) run(() => openMenu($('#plus'), chatOptions()))
  else if (mod && e.shiftKey && (k === ';' || e.code === 'Semicolon')) run(() => {
    const last = [...(state.conv?.messages || [])].reverse().find(m => m.role === 'assistant' && m.text)
    last ? copy(last.text) : say('No reply to copy yet.')
  })
  else if (mod && e.shiftKey && k === 'backspace' && state.conv) run(() => deleteConversation(state.conv))
  else if (e.key === 'Escape' && state.busy.has(state.conv?.id) && !$('#palette').open) run(stop)
  else if (e.key === 'Escape' && e.shiftKey) run(() => $('#prompt').focus())
  else if (e.key === '?' && !typing) run(() => go('#/settings/shortcuts'))
})

// ---------- usage: each plan has a budget per window (6 h 28 min by default), shown as a percentage ----------
const usedPct = kind => {
  const u = state.usage?.[kind]
  return u?.limit ? Math.min(100, Math.round((u.used / u.limit) * 100)) : u ? 100 : 0
}
const resetAt = () => (state.usage ? new Date(state.usage.window_end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'soon')
ctx.usedPct = usedPct
ctx.resetAt = resetAt
const ERRORS = {
  late: () => 'No answer came. Retry in a moment.',
  rate_limited: () => 'Too many messages in a short time. Wait a minute, then try again.',
  chat_limit: () => `You've used 100% of online chat for this window. It resets at ${resetAt()}. Offline chat has no limit, and your own API key is not counted.`,
  feature_off: () => 'This feature is turned off right now.',
  file_type: () => 'One of the attachments is not a PDF or picture OCADE accepts.',
  file_active_content: () => 'A PDF was refused because it contains scripts or embedded files.',
  files_too_large: () => 'The attachments are too large together. Send up to 12 MB of PDFs and pictures per message.',
  too_many_files: () => 'Attach up to 8 files per message.',
  own_key_failed: () => 'Your own API key did not answer. Check it in Settings → API keys, or remove it to use OCADE\'s models.',
  approval_expired: () => 'That permission request ran out. Send the message again.',
  too_large: () => 'This message is too large. Send fewer or smaller files.'
}
async function refreshUsage() {
  if (!state.session || !navigator.onLine) return
  const { data } = await sb.rpc('ocade_app_my_usage').then(r => r, () => ({}))
  state.usage = data || null
  state.usageRead = true
  renderMeter()
  updateComposer()
}
ctx.refreshUsage = refreshUsage
function renderMeter() {
  const box = $('#meter')
  const waiting = !state.usage && !state.usageRead && Boolean(state.session) && navigator.onLine
  box.hidden = !state.usage && !waiting
  box.title = 'Usage this window. Offline chat is unlimited.'
  if (waiting) return box.replaceChildren(shape('meter'))
  if (!state.usage) return
  const pro = state.usage.plan === 'pro'
  box.replaceChildren(el('div', { className: 'meter-head' }, el('strong', { textContent: pro ? 'Pro plan' : 'Free plan' }), el('small', { textContent: 'Resets ' + resetAt() })),
    ...[['chat', 'Chat', flagOn('online_chat')], ['task', 'Control', flagOn('control')]].filter(r => r[2]).map(([kind, label]) => {
      const pct = usedPct(kind)
      const bar = el('div', { className: 'meter-bar' + (pct >= 90 ? ' hot' : pct >= 70 ? ' warm' : ''), role: 'progressbar', ariaLabel: (kind === 'chat' ? 'Online chat' : 'OCADE Control') + ' used', ariaValueMin: 0, ariaValueMax: 100, ariaValueNow: pct }, el('i'))
      bar.firstChild.style.width = pct + '%'
      return el('div', { className: 'meter-row' }, el('span', { textContent: label }), el('small', { textContent: pct + '%' }), bar)
    }))
}

// ---------- site settings: feature flags, models and limits, applied live (Realtime) without a reload ----------
const flagOn = name => state.site.flags.maintenance !== true && state.site.flags[name] !== false
ctx.flagOn = flagOn
ctx.openCanvas = openCanvas
ctx.pdf = () => import(new URL('/app-pdf.js?v=' + (MY_VERSION || ''), location.origin).href)
ctx.maker = () => import(new URL('/app-make.js?v=' + (MY_VERSION || ''), location.origin).href) // fetched the first time something is drawn or filmed
// A preview changed in the large view is drawn again in the chat.
document.addEventListener('ocade:made', e => { for (const m of state.conv?.messages || []) if (m.made?.some(t => t.ref.id === e.detail)) rerender(state.conv, m) })
function applySite() {
  for (const n of $$('[data-nav=control]')) n.hidden = !flagOn('control')
  $('#maintenance').hidden = state.site.flags.maintenance !== true
  showModel()
  renderMeter()
  updateComposer()
  const v = state.route?.view
  if ((v === 'offline' && !flagOn('offline_chat')) || (v === 'control' && !flagOn('control'))) go('#/online')
}
/** Whether a key of the person's own answers and makes pictures. The key itself never leaves the server. */
ctx.readKey = async () => {
  const { keys } = await api('byok-status', {}).catch(() => ({}))
  state.ownKey = Boolean(keys?.some(k => k.enabled))
  drawNote()
}
async function loadSite() {
  const { data } = await sb.from('ocade_app_settings').select('key,value').then(r => r, () => ({}))
  for (const r of Array.isArray(data) ? data : []) state.site[r.key] = r.value
  applySite()
}
let siteChannel
function watchSite() {
  if (siteChannel) return
  siteChannel = sb.channel('ocade-site')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ocade_app_settings' }, p => {
      if (!p.new?.key) return
      state.site[p.new.key] = p.new.value
      applySite()
      if (p.new.key === 'limits') refreshUsage()
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ocade_app_notices' }, p => {
      state.notices.unshift(p.new)
      renderBell()
      say(p.new.title, { label: 'View', run: () => $('#bell').click() })
    })
    .subscribe()
}

// ---------- notifications from the OCADE team ----------
const readNotices = () => new Set(JSON.parse(localStorage.getItem('ocade.notices.read') || '[]'))
async function loadNotices() {
  const { data } = await sb.from('ocade_app_notices').select('*').order('created_at', { ascending: false }).limit(20).then(r => r, () => ({}))
  state.notices = Array.isArray(data) ? data : []
  renderBell()
}
function renderBell() {
  const unread = state.notices.filter(n => !readNotices().has(n.id)).length
  $('#bell-count').hidden = !unread
  $('#bell-count').textContent = unread > 9 ? '9+' : String(unread)
  $('#bell').ariaLabel = unread ? `Notifications, ${unread} unread` : 'Notifications'
}
$('#bell').onclick = e => {
  const read = readNotices()
  openMenu(e.currentTarget, state.notices.length ? state.notices.slice(0, 10).map(n => ({ text: n.title, sub: n.body ? n.body.slice(0, 140) : new Date(n.created_at).toLocaleString(), icon: read.has(n.id) ? 'check' : n.level === 'warning' ? 'alert' : 'bell', run: () => {} }))
    : [{ label: 'No notifications yet' }])
  localStorage.setItem('ocade.notices.read', JSON.stringify([...new Set([...read, ...state.notices.map(n => n.id)])].slice(-200)))
  renderBell()
}

// ---------- live updates (release.js): never while something unsaved is open ----------
const MY_VERSION = new URL(document.querySelector('script[src*="/app.js"]')?.src || location.href).searchParams.get('v')
watchCrashes(BASE, KEY, MY_VERSION || '')
watchRelease({ version: MY_VERSION, el, beforeReload: () => chatBox.flush(),
  busy: () => Boolean(state.busy.size || chatBox.holding() || $('#prompt').value.trim() || document.querySelector('dialog[open]') || !$('#form-panel').hidden || state.route.view in STUDIOS) })

// ---------- prompt enhancer (the magic pen) ----------
async function enhance() {
  const before = $('#prompt').value.trim()
  const from = draftKey()
  if (!before) return say('Type a rough idea first, then choose Enhance prompt.')
  if (state.enhancing) return
  state.enhancing = true
  updateComposer()
  try {
    const { text } = await api('enhance', { text: before, mode: state.mode })
    // Another chat was opened, or the text was changed or sent meanwhile: that stays as the person left it.
    if (draftKey() !== from || $('#prompt').value.trim() !== before) return
    chatBox.set(text)
    say('Prompt enhanced.', { label: 'Undo', run: () => chatBox.set(before) })
  } catch (e) {
    say(e.status === 429 ? 'Too many enhancements this hour. Try again later.' : ERRORS[e.message]?.() || 'The prompt could not be enhanced right now.')
  } finally {
    state.enhancing = false
    updateComposer()
    $('#prompt').focus()
  }
}

// ---------- sign-out ----------
let leaving = false // set while this page navigates away after signing out
/** Deletes the account on the server (every device, task, memory and connector with it), then this browser's copy. */
async function deleteAccount() {
  const email = await ask({ title: 'Delete your OCADE account?', text: `This permanently deletes ${state.account.email}, its connected devices, tasks, saved memory and connectors on every device, and this browser's chats and files. It cannot be undone. Type your email to confirm.`, input: 'Email address', ok: 'Delete account', danger: true })
  if (!email) return
  if (email.toLowerCase() !== (state.account.email || '').toLowerCase()) return say('That email does not match this account.')
  try {
    await api('delete-account', { confirm: email })
  } catch (e) {
    return say(e.message === 'owner_account' ? 'The owner account cannot be deleted here.' : 'The account could not be deleted. Check your connection and try again.')
  }
  const id = state.account.id
  await clearBrowser()
  for (const key of Object.keys(localStorage)) if (key.includes(id)) localStorage.removeItem(key)
  leaving = true
  await sb.auth.signOut({ scope: 'local' }).catch(() => {})
  location.href = '/?deleted=1'
}
ctx.deleteAccount = deleteAccount
ctx.api = (route, body) => api(route, body)
ctx.renderBell = () => renderBell()

async function signOut() {
  const keep = await new Promise(resolve => {
    const d = $('#ask-dialog')
    ask({ title: 'Sign out of OCADE?', text: 'On a shared computer, remove your chats, memory and files, and every document, picture, note and code project in this browser. Kept data stays available to offline chat here.', ok: 'Sign out and remove data', danger: true }).then(v => resolve(v ? false : d.returnValue === 'keep' ? true : null))
    const keepBtn = el('button', { className: 'btn', value: 'keep', textContent: 'Sign out, keep data' })
    $('#ask-ok').before(keepBtn)
    d.addEventListener('close', () => keepBtn.remove(), { once: true })
  })
  if (keep === null) return
  document.cookie = 'ocade_staff=; path=/admin; max-age=0; secure'
  for (const n of $$('[data-staff]')) n.hidden = true
  if (!keep) await clearBrowser()
  leaving = true
  await sb.auth.signOut().catch(() => {})
  location.href = '/'
}

/** Ends every session of the account. The page leaves by itself, so the sign-out event must not reload it first. */
ctx.signOutEverywhere = async () => {
  leaving = true
  await sb.auth.signOut({ scope: 'global' }).catch(() => {})
  location.href = '/'
}
async function endedElsewhere() {
  clearTimeout(timer)
  leaving = true
  await sb.auth.signOut({ scope: 'local' }).catch(() => {})
  sessionStorage.setItem('ocade.ended', '1')
  location.href = '/app'
}
document.addEventListener('ocade:synced', () => {
  renderHistory()
  const conv = state.conv && state.store.get(state.conv.id)
  if (conv && conv !== state.conv && !state.busy.has(conv.id)) openConversation(conv)
})

// Another tab of this account saved its chats: show them here too, unless a message is being edited on this screen.
addEventListener('storage', e => {
  if (!state.store || (e.key && e.key !== `ocade.v2.${state.account.id}.convos`)) return
  const changed = state.store.pull()
  const conv = state.conv
  if (!changed.size) return
  if (conv && !conv.temporary && !state.store.get(conv.id)) return go('#/' + conv.mode)
  renderHistory()
  if (conv && changed.has(conv.id) && !$('#messages .edit-box')) {
    $('#view-title').textContent = conv.title
    renderThread(true)
  }
})

// ---------- shell ----------
let timer
const RETURN_TO = { '/admin': '/admin' }
const next = RETURN_TO[new URLSearchParams(location.search).get('next')]
function useAccount(a) {
  state.account = a
  state.store = accountStore(a.id)
  forgetLoaded()
  state.devicesRead = undefined
  try { state.devices = JSON.parse(localStorage.getItem(`ocade.v2.${a.id}.devices`)) || [] } catch { state.devices = [] }
  $('#who').textContent = state.store.settings().name || a.email
  $('#avatar').textContent = [...(state.store.settings().name || a.email || '?').trim()][0].toUpperCase() // a whole letter, also when it is an emoji
}
ctx.useAccount = a => {
  useAccount(a)
  route()
}
function openShell() {
  ready()
  $('#login').hidden = true
  $('#app').hidden = false
  renderMeter()
  if (!location.hash) history.replaceState(null, '', '#/' + (state.store.settings().defaultMode || 'online'))
  route()
}
/** Only staff and the owner get the dashboard link and the cookie the server checks before /admin exists for them. */
async function staffGate(s) {
  const { data } = await sb.rpc('ocade_my_staff').then(r => r, () => ({}))
  state.staff = Boolean(data?.length)
  for (const n of $$('[data-staff]')) n.hidden = !state.staff
  const owner = data?.some?.(x => x.role === 'primary_owner' || x.role === 'backup_owner')
  const dash = $('[data-nav=admin]')
  if (dash) dash.lastChild.textContent = owner ? 'Owner dashboard' : 'Staff dashboard'
  document.cookie = state.staff
    ? `ocade_staff=${s.access_token}; path=/admin; max-age=3600; samesite=strict; secure`
    : 'ocade_staff=; path=/admin; max-age=0; secure'
}
async function enter(s) {
  if (next) return staffGate(s).then(() => location.replace(next))
  staffGate(s)
  if (state.session?.user.id === s.user.id) return void (state.session = s) // a refreshed token, same account
  state.session = s
  remember(s.user)
  useAccount({ id: s.user.id, email: s.user.email || 'Signed in' })
  openShell()
  refreshOffline()
  await loadSite()
  if (prefs().uiLang && prefs().uiLang !== 'en') applyLanguage()
  watchSite()
  refreshUsage()
  ctx.readKey()
  loadNotices()
  await onboard(ctx) // first sign-in, or new terms
  // Poll quickly while a task runs, so its status line keeps up; slowly otherwise.
  const sync = startSync(ctx)
  let rounds = 0
  const poll = async () => {
    if (document.visibilityState === 'visible' && navigator.onLine) {
      await loadDevices().then(loadTasks).catch(() => {})
      if (syncOn(ctx)) await sync().catch(() => {})
      // Signed out from another device: leave at once, not when this browser's token runs out.
      if (rounds++ % 5 === 0 && (await sb.rpc('ocade_app_session_ok').then(r => r.data, () => null)) === false) return endedElsewhere()
    }
    const live = [...state.tasks.values()].some(t => ['queued', 'running'].includes(t.status))
    clearTimeout(timer)
    timer = setTimeout(poll, live ? 1200 : 4000)
  }
  clearTimeout(timer)
  poll()
}

/** No internet: the last account used here opens straight into offline chat, without the server. */
function enterOffline() {
  const [last] = knownAccounts()
  if (!last) return showLogin()
  useAccount(last)
  if (!location.hash.startsWith('#/offline')) history.replaceState(null, '', '#/offline')
  openShell()
}

async function start() {
  if (!navigator.onLine) return enterOffline()
  const params = new URLSearchParams(location.search)
  const code = params.get('code')
  const tokenHash = params.get('token_hash')
  if (code || tokenHash) {
    history.replaceState(null, '', '/app' + location.hash)
    // A token_hash is not bound to this browser: only honour one this browser asked for in the last hour, and
    // never swap it in over a live session (that would sign the visitor into someone else's account).
    const asked = Number(localStorage.getItem('ocade.pendingOtp')) > Date.now() - 3600e3
    const { data: current } = tokenHash ? await sb.auth.getSession() : { data: {} }
    if (tokenHash && (!asked || current?.session)) say('Open the sign-in link in the browser where you requested it.')
    else {
      localStorage.removeItem('ocade.pendingOtp')
      const { error } = code
        ? await sb.auth.exchangeCodeForSession(code)
        : await sb.auth.verifyOtp({ token_hash: tokenHash, type: params.get('type') === 'email' ? 'email' : 'magiclink' })
      if (error) say('Sign-in did not complete. Please try again.')
    }
  }
  const { data } = await sb.auth.getSession().catch(() => ({ data: {} }))
  if (data?.session) return enter(data.session)
  if (!navigator.onLine) return enterOffline()
  showLogin()
}
sb.auth.onAuthStateChange((event, s) => {
  if (s && event === 'SIGNED_IN' && s.access_token !== state.session?.access_token) enter(s)
  else if (event === 'SIGNED_OUT' && navigator.onLine && !leaving) location.reload()
})
start()
