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
