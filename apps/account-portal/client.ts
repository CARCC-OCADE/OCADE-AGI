import { createClient, type SupabaseClient } from '@supabase/supabase-js'

import { clearAccountView, computerCard as drawComputer, renderUsage as drawUsage, hasUnsavedStaffEdits, STAFF_FIELDS, staffRow } from './render'
import { type Computer, isConnectionFailure, parseLimit, RefreshGate, type StaffLimits, type UsageView } from './view'

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)

  if (!node) {throw new Error('Account interface unavailable')}

  return node as T
}

function text(id: string, value: string): void { element(id).textContent = value }

function show(id: string, visible: boolean): void { element(id).hidden = !visible }
let client: SupabaseClient
const gate = new RefreshGate()
let busy = false

/** Plain-language result for each category the key service reports; no provider text is ever shown. */
const RESULT_TEXT: Record<string, string> = {
  valid: 'Connection works. The provider accepted this key.',
  invalid: 'The provider refused this key.',
  quota: 'The provider reports a quota or rate limit for this key.',
  unavailable: 'The provider is unavailable right now. Try again later.',
  unreachable: 'The endpoint could not be reached.',
  model_unavailable: 'The provider does not list this model.',
  endpoint_not_found: 'This endpoint has no model list. Check the base URL.',
  endpoint_refused: 'This endpoint is not allowed. Use an https address with a public host name.',
  not_configured: 'No key is saved yet.'
}

/** Only Gemini keys can be stored; an OpenAI-compatible endpoint can be tested but not saved. */
function syncProvider(): void {
  const compatible = element<HTMLSelectElement>('provider').value === 'openai_compatible'

  show('endpoint-field', compatible)
  show('model-field', compatible)
  element<HTMLButtonElement>('save-key').disabled = compatible
}

async function runTest(saved: boolean): Promise<void> {
  if (busy) {return}
  const provider = element<HTMLSelectElement>('provider').value
  const key = element<HTMLInputElement>('provider-key').value.trim()

  if (!saved && key === '') {
    text('test-result', 'Enter a key to test it, or test the saved key.')

    return
  }
  busy = true
  const account = gate.account
  const controls = ['test-key', 'test-saved-key', 'save-key', 'remove-key'].map(id => element<HTMLButtonElement>(id))

  controls.forEach(control => { control.disabled = true })
  text('test-result', 'Testing…')
  const model = element<HTMLInputElement>('model').value.trim()
  const body = saved ? { action: 'test-saved' }
    : { action: 'test', provider, key, ...(provider === 'openai_compatible' ? { baseUrl: element<HTMLInputElement>('endpoint').value.trim(), model: model || undefined } : {}) }

  try {
    const { data, error } = await client.functions.invoke('ocade-provider-keys', { method: 'POST', body })

    // A result for a previous account must never be shown to the one now signed in.
    if (account !== gate.account) {return}

    if (error) {
      text('test-result', error.context instanceof Response && error.context.status === 400 ? 'Check the key, endpoint and model format.' : 'The test could not be completed. Refresh and retry.')

      return
    }
    text('test-result', typeof data?.result === 'string' && RESULT_TEXT[data.result] ? RESULT_TEXT[data.result] : 'The test could not be completed. Refresh and retry.')
  } catch { if (account === gate.account) {text('test-result', 'The test could not be completed. Refresh and retry.')} }
  finally {
    busy = false
    controls.forEach(control => { control.disabled = false })
    syncProvider()
  }
}

async function refreshKeys(token?: number): Promise<void> {
  const { data, error } = await client.functions.invoke('ocade-provider-keys', { method: 'GET' })

  if (token !== undefined && !gate.current(token)) {return}

  if (error) {
    show('keys', false)

    if (!(error.context instanceof Response && error.context.status === 401)) {text('notice', 'Usage loaded. Personal key settings are temporarily unavailable.')}

    return
  }

  show('keys', true)
  text('key-status', data.configured ? `Personal key connected · ending ${data.lastFour}` : 'Using OCADE included access.')
  show('remove-key', data.configured === true)
}

async function revokeComputer(computer: Computer, button: HTMLButtonElement): Promise<void> {
  const account = gate.account
  button.disabled = true

  try {
    const { data, error } = await client.rpc('ocade_revoke_my_computer', { p_device: computer.id })

    if (account !== gate.account) {return}

    if (error) {throw new Error('Refused')}
    text('computer-message', data === true ? `${computer.name} was revoked.` : `${computer.name} was already revoked.`)
    await refreshComputers()
  } catch {
    if (account !== gate.account) {return}
    text('computer-message', 'The computer could not be revoked. Refresh and retry.')
    button.disabled = false
  }
}

async function refreshComputers(token?: number): Promise<void> {
  const { data, error } = await client.rpc('ocade_my_computers')

  if (token !== undefined && !gate.current(token)) {return}

  if (error || !Array.isArray(data)) {
    show('computers', false)

    return
  }

  const rows = element('computer-rows')
  rows.replaceChildren(...(data as Computer[]).map(computer => drawComputer(document, computer, Date.now(), button => {
    if (window.confirm(`Revoke ${computer.name}? It will stop receiving anything from OCADE.`)) {void revokeComputer(computer, button)}
  })))

  if (data.length === 0) {
    text('computer-message', 'No computers are paired yet. Install OCADE Companion and choose Connect computer to pair one.')
  }

  show('computers', true)
}

async function saveStaff(entry: StaffLimits, form: HTMLElement, values: Record<string, string>, save: HTMLButtonElement): Promise<void> {
  const account = gate.account
  save.disabled = true

  try {
    const [chat, work, shared, weekly, offline] = STAFF_FIELDS.map(([field, , required]) => parseLimit(values[field], required))
    const { error } = await client.rpc('ocade_set_staff_usage_limits', { target_user: entry.user_id, chat_session: chat, work_session: work, shared_session: shared, weekly, offline_session: offline })

    if (account !== gate.account) {return}

    if (error) {throw new Error('Refused')}
    form.dataset.dirty = ''
    text('staff-message', `Saved limits for ${entry.email}.`)
  } catch (error) {
    if (account !== gate.account) {return}
    text('staff-message', error instanceof Error && error.message !== 'Refused' ? error.message : 'The limits could not be saved. Refresh and retry.')
  } finally { save.disabled = false }
}

async function refreshStaff(token?: number): Promise<void> {
  const { data, error } = await client.rpc('ocade_owner_staff_limits')

  if (token !== undefined && !gate.current(token)) {return}

  if (error || !Array.isArray(data)) {
    show('staff', false)

    return
  }

  // A focus-triggered refresh must not wipe limits the owner is still typing.
  if (hasUnsavedStaffEdits(document)) {return}

  element('staff-rows').replaceChildren(...(data as StaffLimits[]).map(entry => staffRow(document, entry, (form, values, save) => { void saveStaff(entry, form, values, save) })))
  text('staff-message', data.length === 0 ? 'No staff accounts to configure.' : '')
  show('staff', true)
}

async function refresh(supersede = false): Promise<void> {
  const token = gate.begin(supersede)

  if (token === null) {return}

  try {
    const { data, error } = await client.auth.getUser()

    if (!gate.current(token)) {return}

    // Offline is not signed out: keep what is shown and say the connection is the problem.
    if (isConnectionFailure(error)) {
      text('notice', 'You appear to be offline, or OCADE cannot be reached. What you see may be out of date. Reconnect and choose Refresh.')

      return
    }

    if (error || !data.user) {
      gate.switched(null)
      clearAccountView(document); show('signin', true)
      text('notice', 'Sign in in the new tab, then return here. Your account refreshes automatically.')

      return
    }

    // Another account must never see the previous one's details, drafts or unsaved key.
    if (gate.switched(data.user.id)) {clearAccountView(document)}
    show('signin', false); text('account', data.user.email ?? 'Signed in')
    const usage = await client.rpc('ocade_my_usage')

    if (!gate.current(token)) {return}

    if (usage.error || !usage.data) {throw new Error('Usage unavailable')}
    drawUsage(document, usage.data as UsageView); text('notice', '')
    await refreshKeys(token)
    await refreshComputers(token)
    await refreshStaff(token)
  } catch { if (gate.current(token)) {text('notice', 'Account details could not be loaded. Please refresh or sign in again.')} }
  finally { gate.end(token) }
}

async function updateKey(method: 'POST' | 'DELETE'): Promise<void> {
  if (busy) {return}
  busy = true
  const account = gate.account
  element<HTMLButtonElement>('save-key').disabled = true
  element<HTMLButtonElement>('remove-key').disabled = true
  const input = element<HTMLInputElement>('provider-key')
  const key = input.value.trim()
  input.value = ''

  try {
    const result = await client.functions.invoke('ocade-provider-keys', { method, ...(method === 'POST' ? { body: { key } } : {}) })

    if (account !== gate.account) {return}

    if (result.error) {throw new Error('Key operation refused')}
    text('key-message', method === 'POST' ? 'Your key is connected.' : 'Personal key disconnected. Included access is now selected.')
    await refreshKeys()
  } catch { if (account === gate.account) { text('key-message', 'The request could not be confirmed. Refresh key status before retrying.'); await refreshKeys() } }
  finally { busy = false; syncProvider(); element<HTMLButtonElement>('remove-key').disabled = false }
}

async function boot(): Promise<void> {
  const response = await fetch('/account/config', { credentials: 'omit', cache: 'no-store' })

  if (!response.ok) {throw new Error('Configuration unavailable')}
  const config = await response.json()

  if (config.url !== 'https://sazhgaisyhkdbrooycdv.supabase.co' || !config.publishableKey?.startsWith('sb_publishable_')) {throw new Error('Invalid configuration')}
  client = createClient(config.url, config.publishableKey, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true } })
  element('refresh').addEventListener('click', () => { void refresh() })
  element('key-form').addEventListener('submit', event => { event.preventDefault(); void updateKey('POST') })
  element('provider').addEventListener('change', () => { text('test-result', ''); syncProvider() })
  element('test-key').addEventListener('click', () => { void runTest(false) })
  element('test-saved-key').addEventListener('click', () => { void runTest(true) })
  syncProvider()
  element('remove-key').addEventListener('click', () => {
    if (window.confirm('Disconnect your personal key and return to OCADE included access?')) {void updateKey('DELETE')}
  })
  window.addEventListener('focus', () => { void refresh() })
  client.auth.onAuthStateChange(() => { setTimeout(() => { void refresh(true) }, 0) })
  await refresh()
}

void boot().catch(() => { text('notice', 'Account settings are temporarily unavailable.'); show('signin', true) })
