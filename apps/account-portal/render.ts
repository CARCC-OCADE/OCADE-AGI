import { type Computer, COMPUTER_STATUS_LABEL, computerStatus, percentage, resetTime, type StaffLimits, type UsageView, windowName } from './view'

function byId<T extends HTMLElement>(root: Document, id: string): T {
  const node = root.getElementById(id)

  if (!node) {throw new Error('Account interface unavailable')}

  return node as T
}

/** Render the usage cards. Pure DOM, so it is testable without a network or Supabase client. */
export function renderUsage(root: Document, view: UsageView): void {
  byId(root, 'plan').textContent = view.unlimited ? 'Unlimited product usage · provider limits apply' : view.plan === 'pro' ? 'Pro · ₹1,888 / month' : 'Free'
  const cards = byId(root, 'windows')
  cards.replaceChildren()

  for (const entry of view.windows) {
    const card = root.createElement('article'); card.className = 'card'
    const heading = root.createElement('h3'); heading.textContent = windowName(entry.kind)
    const remaining = root.createElement('strong'); remaining.textContent = entry.unlimited ? 'Unlimited' : `${percentage(entry.remainingPercentage)} left`
    const used = root.createElement('p'); used.textContent = entry.unlimited ? 'Independent allowance' : `${percentage(entry.usedPercentage)} used`
    const reset = root.createElement('p'); reset.textContent = `Resets ${resetTime(entry.resetsAt)}`
    card.append(heading, remaining, used)

    if (!entry.unlimited) {
      const progress = root.createElement('progress'); progress.max = 100; progress.value = entry.usedPercentage!
      progress.setAttribute('aria-label', `${windowName(entry.kind)} percentage used`); card.append(progress)
    }

    card.append(reset); cards.append(card)
  }

  byId(root, 'usage').hidden = false
}

/** One computer card; revocation is delegated so rendering never touches the network. */
export function computerCard(root: Document, computer: Computer, now: number, onRevoke: (button: HTMLButtonElement) => void): HTMLElement {
  const card = root.createElement('article'); card.className = 'card'
  const heading = root.createElement('h3'); heading.textContent = computer.name
  const status = computerStatus(computer, now)
  const state = root.createElement('strong'); state.textContent = COMPUTER_STATUS_LABEL[status]
  const detail = root.createElement('p')
  detail.textContent = [computer.platform, computer.softwareVersion].filter(Boolean).join(' · ') || 'OCADE Companion'
  card.append(heading, state, detail)

  if (status !== 'revoked') {
    const revoke = root.createElement('button'); revoke.type = 'button'; revoke.className = 'secondary'; revoke.textContent = 'Revoke this computer'
    revoke.addEventListener('click', () => { onRevoke(revoke) })
    card.append(revoke)
  }

  return card
}

export const STAFF_FIELDS = [
  ['chat_session_limit', 'Online Chat / session', true],
  ['work_session_limit', 'OCADE WORK / session', true],
  ['shared_session_limit', 'Shared session', false],
  ['weekly_limit', 'Weekly online', false],
  ['offline_session_limit', 'Offline Chat / session', false]
] as const

/** One staff limits form; saving is delegated with the raw field text, so validation stays in one place. */
export function staffRow(root: Document, entry: StaffLimits, onSave: (form: HTMLElement, values: Record<string, string>, save: HTMLButtonElement) => void): HTMLElement {
  const form = root.createElement('form'); form.className = 'card staff-row'
  const heading = root.createElement('h3'); heading.textContent = `${entry.email} · ${entry.role}`
  form.append(heading)
  const inputs = new Map<string, HTMLInputElement>()

  for (const [field, label, required] of STAFF_FIELDS) {
    const wrapper = root.createElement('label'); wrapper.textContent = label
    const input = root.createElement('input'); input.type = 'text'; input.inputMode = 'numeric'; input.required = required
    input.maxLength = 7; input.value = entry[field] === null ? '' : String(entry[field]); inputs.set(field, input)
    input.addEventListener('input', () => { form.dataset.dirty = 'true' })
    wrapper.append(input); form.append(wrapper)
  }

  const save = root.createElement('button'); save.type = 'submit'; save.textContent = 'Save limits'; form.append(save)

  form.addEventListener('submit', event => {
    event.preventDefault()
    onSave(form, Object.fromEntries([...inputs].map(([field, input]) => [field, input.value])), save)
  })

  return form
}

/** True while the owner has typed into a staff form and not saved yet. */
export function hasUnsavedStaffEdits(root: Document): boolean {
  return root.querySelector('#staff-rows [data-dirty="true"]') !== null
}

/** Removes everything account-specific from the page: on sign-out and before another account loads. */
export function clearAccountView(root: Document): void {
  for (const id of ['usage', 'keys', 'computers', 'staff']) {
    const section = root.getElementById(id)

    if (section) { section.hidden = true }
  }

  for (const id of ['account', 'plan', 'windows', 'key-status', 'key-message', 'computer-rows', 'computer-message',
    'staff-rows', 'staff-message']) {
    root.getElementById(id)?.replaceChildren()
  }

  const key = root.getElementById('provider-key')

  if (key instanceof HTMLInputElement) { key.value = '' }
}
