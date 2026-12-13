export interface UsageWindow {
  kind: string
  unlimited: boolean
  usedPercentage?: number
  remainingPercentage?: number
  resetsAt: string
}
export interface UsageView {
  plan: 'free' | 'pro'
  unlimited: boolean
  monthlyPriceInr?: number
  windows: UsageWindow[]
}
const names: Record<string, string> = { online_session: 'Chat + OCADE WORK', chat_session: 'Online Chat', work_session: 'OCADE WORK', online_week: 'Shared online week', offline_session: 'Offline Chat' }

export function windowName(kind: string): string { return names[kind] ?? 'Allowance' }

export function percentage(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {throw new Error('Invalid percentage')}

  return `${Number(value.toFixed(2))}%`
}

export function resetTime(value: string): string {
  const date = new Date(value)

  if (!Number.isFinite(date.getTime())) {throw new Error('Invalid reset time')}

  return date.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
}

export interface StaffLimits {
  user_id: string
  email: string
  role: string
  chat_session_limit: number | null
  work_session_limit: number | null
  shared_session_limit: number | null
  weekly_limit: number | null
  offline_session_limit: number | null
}
export const LIMIT_MAX = 1_000_000

/** Parse one limit field: empty is "plan default" (null) only when the database allows it. */
export function parseLimit(value: string, required: boolean): number | null {
  const trimmed = value.trim()

  if (trimmed === '') {
    if (required) {throw new Error('A required limit is missing')}

    return null
  }

  if (!/^\d{1,7}$/.test(trimmed)) {throw new Error('Limits must be whole numbers')}
  const number = Number(trimmed)

  if (number > LIMIT_MAX) {throw new Error('Limit is too large')}

  return number
}

export interface Computer {
  id: string
  name: string
  platform: string | null
  kind: string | null
  softwareVersion: string | null
  createdAt: string
  lastSeenAt: string | null
  revokedAt: string | null
}
export const ONLINE_WINDOW_MS = 2 * 60 * 1000

export function computerStatus(computer: Computer, now: number): 'revoked' | 'online' | 'offline' | 'never-connected' {
  if (computer.revokedAt) {return 'revoked'}

  if (!computer.lastSeenAt) {return 'never-connected'}
  const seen = new Date(computer.lastSeenAt).getTime()

  return Number.isFinite(seen) && now - seen <= ONLINE_WINDOW_MS && now >= seen - ONLINE_WINDOW_MS ? 'online' : 'offline'
}

export const COMPUTER_STATUS_LABEL = { revoked: 'Revoked', online: 'Online', offline: 'Offline', 'never-connected': 'Waiting for first connection' } as const

/**
 * Orders account refreshes. A refresh started by a sign-in, sign-out or account change supersedes
 * any refresh still in flight, whose late responses must not repaint the page; an ordinary
 * refresh (focus, Refresh button) never interrupts one that is already running.
 */
export class RefreshGate {
  private generation = 0
  private running = false
  private userId: string | null | undefined
  private epoch = 0

  begin(supersede: boolean): number | null {
    if (this.running && !supersede) { return null }

    this.running = true

    return ++this.generation
  }

  current(token: number): boolean { return token === this.generation }

  end(token: number): void {
    if (this.current(token)) { this.running = false }
  }

  /** Changes whenever the signed-in account changes; an action started under another value must not paint. */
  get account(): number { return this.epoch }

  /** True when this account differs from the one last seen; sign-out (null) counts as a change. */
  switched(userId: string | null): boolean {
    const changed = this.userId !== undefined && this.userId !== userId

    this.userId = userId

    if (changed) { this.epoch++ }

    return changed
  }
}

/** A request that never reached Supabase (offline, DNS, timeout) says nothing about who is signed in. */
export function isConnectionFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) { return false }

  const { name, status } = error as { name?: unknown; status?: unknown }

  return name === 'AuthRetryableFetchError' || status === 0
}
