import { createClient, type SupabaseClient } from '@supabase/supabase-js'

import { type Computer, COMPUTER_STATUS_LABEL, computerStatus, parseLimit, percentage, resetTime, type StaffLimits, type UsageView, windowName } from './view'

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)

  if (!node) {throw new Error('Account interface unavailable')}

  return node as T
}

function text(id: string, value: string): void { element(id).textContent = value }

function show(id: string, visible: boolean): void { element(id).hidden = !visible }
let client: SupabaseClient
let refreshing = false
let busy = false

function renderUsage(view: UsageView): void {
  text('plan', view.unlimited ? 'Unlimited product usage · provider limits apply' : view.plan === 'pro' ? 'Pro · ₹1,888 / month' : 'Free')
  const cards = element('windows')
  cards.replaceChildren()

  for (const entry of view.windows) {
    const card = document.createElement('article'); card.className = 'card'
    const heading = document.createElement('h3'); heading.textContent = windowName(entry.kind)
    const remaining = document.createElement('strong'); remaining.textContent = entry.unlimited ? 'Unlimited' : `${percentage(entry.remainingPercentage)} left`
    const used = document.createElement('p'); used.textContent = entry.unlimited ? 'Independent allowance' : `${percentage(entry.usedPercentage)} used`
    const reset = document.createElement('p'); reset.textContent = `Resets ${resetTime(entry.resetsAt)}`
    card.append(heading, remaining, used)

    if (!entry.unlimited) {
      const progress = document.createElement('progress'); progress.max = 100; progress.value = entry.usedPercentage!
      progress.setAttribute('aria-label', `${windowName(entry.kind)} percentage used`); card.append(progress)
    }

    card.append(reset); cards.append(card)
  }

  show('usage', true)
}

async function refreshKeys(): Promise<void> {
  const { data, error } = await client.functions.invoke('ocade-provider-keys', { method: 'GET' })

  if (error) {
    show('keys', false)

    if (!(error.context instanceof Response && error.context.status === 401)) {text('notice', 'Usage loaded. Personal key settings are temporarily unavailable.')}

    return
  }

  show('keys', true)
  text('key-status', data.configured ? `Personal key connected · ending ${data.lastFour}` : 'Using OCADE included access.')
  show('remove-key', data.configured === true)
}

function computerCard(computer: Computer): HTMLElement {
  const card = document.createElement('article'); card.className = 'card'
  const heading = document.createElement('h3'); heading.textContent = computer.name
  const status = computerStatus(computer, Date.now())
  const state = document.createElement('strong'); state.textContent = COMPUTER_STATUS_LABEL[status]
  const detail = document.createElement('p')
  detail.textContent = [computer.platform, computer.softwareVersion].filter(Boolean).join(' · ') || 'OCADE Companion'
  card.append(heading, state, detail)

  if (status !== 'revoked') {
    const revoke = document.createElement('button'); revoke.type = 'button'; revoke.className = 'secondary'; revoke.textContent = 'Revoke this computer'
    revoke.addEventListener('click', () => {
      if (window.confirm(`Revoke ${computer.name}? It will stop receiving anything from OCADE.`)) {void revokeComputer(computer, revoke)}
    })
    card.append(revoke)
  }

  return card
}

async function revokeComputer(computer: Computer, button: HTMLButtonElement): Promise<void> {
  button.disabled = true

  try {
    const { data, error } = await client.rpc('ocade_revoke_my_computer', { p_device: computer.id })

    if (error) {throw new Error('Refused')}
    text('computer-message', data === true ? `${computer.name} was revoked.` : `${computer.name} was already revoked.`)
    await refreshComputers()
  } catch {
    text('computer-message', 'The computer could not be revoked. Refresh and retry.')
    button.disabled = false
  }
}

async function refreshComputers(): Promise<void> {
  const { data, error } = await client.rpc('ocade_my_computers')

  if (error || !Array.isArray(data)) {
    show('computers', false)

    return
  }

  const rows = element('computer-rows')
  rows.replaceChildren(...(data as Computer[]).map(computerCard))

  if (data.length === 0) {
    text('computer-message', 'No computers are paired yet. Install OCADE Companion and choose Connect computer to pair one.')
  }

  show('computers', true)
}

const STAFF_FIELDS = [
  ['chat_session_limit', 'Online Chat / session', true],
  ['work_session_limit', 'OCADE WORK / session', true],
  ['shared_session_limit', 'Shared session', false],
  ['weekly_limit', 'Weekly online', false],
  ['offline_session_limit', 'Offline Chat / session', false]
] as const

function staffRow(entry: StaffLimits): HTMLElement {
  const form = document.createElement('form'); form.className = 'card staff-row'
  const heading = document.createElement('h3'); heading.textContent = `${entry.email} · ${entry.role}`
  form.append(heading)
  const inputs = new Map<string, HTMLInputElement>()

  for (const [field, label, required] of STAFF_FIELDS) {
    const wrapper = document.createElement('label'); wrapper.textContent = label
    const input = document.createElement('input'); input.type = 'text'; input.inputMode = 'numeric'; input.required = required
    input.maxLength = 7; input.value = entry[field] === null ? '' : String(entry[field]); inputs.set(field, input)
    input.addEventListener('input', () => { form.dataset.dirty = 'true' })
    wrapper.append(input); form.append(wrapper)
  }

  const save = document.createElement('button'); save.type = 'submit'; save.textContent = 'Save limits'; form.append(save)
  form.addEventListener('submit', event => { event.preventDefault(); void saveStaff(entry, form, inputs, save) })

  return form
}

async function saveStaff(entry: StaffLimits, form: HTMLElement, inputs: Map<string, HTMLInputElement>, save: HTMLButtonElement): Promise<void> {
  save.disabled = true

  try {
    const [chat, work, shared, weekly, offline] = STAFF_FIELDS.map(([field, , required]) => parseLimit(inputs.get(field)!.value, required))
    const { error } = await client.rpc('ocade_set_staff_usage_limits', { target_user: entry.user_id, chat_session: chat, work_session: work, shared_session: shared, weekly, offline_session: offline })

    if (error) {throw new Error('Refused')}
    form.dataset.dirty = ''
    text('staff-message', `Saved limits for ${entry.email}.`)
  } catch (error) {
    text('staff-message', error instanceof Error && error.message !== 'Refused' ? error.message : 'The limits could not be saved. Refresh and retry.')
  } finally { save.disabled = false }
}

async function refreshStaff(): Promise<void> {
  const { data, error } = await client.rpc('ocade_owner_staff_limits')

  if (error || !Array.isArray(data)) {
    show('staff', false)

    return
  }

  // A focus-triggered refresh must not wipe limits the owner is still typing.
  if (element('staff-rows').querySelector('[data-dirty="true"]')) {return}

  element('staff-rows').replaceChildren(...(data as StaffLimits[]).map(staffRow))
  text('staff-message', data.length === 0 ? 'No staff accounts to configure.' : '')
  show('staff', true)
}

async function refresh(): Promise<void> {
  if (refreshing) {return}
  refreshing = true

  try {
    const { data, error } = await client.auth.getUser()

    if (error || !data.user) {
      show('usage', false); show('keys', false); show('signin', true)
      text('account', ''); text('notice', 'Sign in in the new tab, then return here. Your account refreshes automatically.');

 return
    }

    show('signin', false); text('account', data.user.email ?? 'Signed in')
    const usage = await client.rpc('ocade_my_usage')

    if (usage.error || !usage.data) {throw new Error('Usage unavailable')}
    renderUsage(usage.data as UsageView); text('notice', '')
    await refreshKeys()
    await refreshComputers()
    await refreshStaff()
  } catch { text('notice', 'Account details could not be loaded. Please refresh or sign in again.') }
  finally { refreshing = false }
}

async function updateKey(method: 'POST' | 'DELETE'): Promise<void> {
  if (busy) {return}
  busy = true
  element<HTMLButtonElement>('save-key').disabled = true
  element<HTMLButtonElement>('remove-key').disabled = true
  const input = element<HTMLInputElement>('provider-key')
  const key = input.value.trim()
  input.value = ''

  try {
    const result = await client.functions.invoke('ocade-provider-keys', { method, ...(method === 'POST' ? { body: { key } } : {}) })

    if (result.error) {throw new Error('Key operation refused')}
    text('key-message', method === 'POST' ? 'Your key is connected.' : 'Personal key disconnected. Included access is now selected.')
    await refreshKeys()
  } catch { text('key-message', 'The request could not be confirmed. Refresh key status before retrying.'); await refreshKeys() }
  finally { busy = false; element<HTMLButtonElement>('save-key').disabled = false; element<HTMLButtonElement>('remove-key').disabled = false }
}

async function boot(): Promise<void> {
  const response = await fetch('/account/config', { credentials: 'omit', cache: 'no-store' })

  if (!response.ok) {throw new Error('Configuration unavailable')}
  const config = await response.json()

  if (config.url !== 'https://sazhgaisyhkdbrooycdv.supabase.co' || !config.publishableKey?.startsWith('sb_publishable_')) {throw new Error('Invalid configuration')}
  client = createClient(config.url, config.publishableKey, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true } })
  element('refresh').addEventListener('click', () => { void refresh() })
  element('key-form').addEventListener('submit', event => { event.preventDefault(); void updateKey('POST') })
  element('remove-key').addEventListener('click', () => {
    if (window.confirm('Disconnect your personal key and return to OCADE included access?')) {void updateKey('DELETE')}
  })
  window.addEventListener('focus', () => { void refresh() })
  client.auth.onAuthStateChange(() => { setTimeout(() => { void refresh() }, 0) })
  await refresh()
}

void boot().catch(() => { text('notice', 'Account settings are temporarily unavailable.'); show('signin', true) })
