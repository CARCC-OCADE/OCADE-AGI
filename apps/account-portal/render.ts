import { type Computer, COMPUTER_STATUS_LABEL, computerStatus, percentage, resetTime, type UsageView, windowName } from './view'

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
