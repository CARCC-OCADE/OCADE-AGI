import type { NativeNotificationInput } from '@/store/native-notifications'
import { dismissNotification, type NotificationInput, type NotificationKind, notify } from '@/store/notifications'

/**
 * Wire shape of a `notification.show` payload — the driver-agnostic
 * `AgentNotice` spine (`agent/credits_tracker.py`) as forwarded by
 * `tui_gateway/server.py`. Snake_case to match the wire.
 *
 * The `text` carries its own leading severity glyph (• ⚠ ✕ ✓) from the Python
 * policy — that's how the CLI/TUI render it (glyph in a status line, no separate
 * icon). The desktop toast is different: every toast renders a kind icon, so we
 * strip the leading glyph and let that icon carry severity (see `stripGlyph`),
 * otherwise the toast shows two markers. The native OS notification keeps the
 * glyph (it has no icon of ours).
 *
 * - `level` is severity: info | warn | error | success.
 * - `kind` is lifetime: `sticky` (stays until an explicit clear) or `ttl`
 *   (self-expires after `ttl_ms`).
 */
export interface AgentNoticePayload {
  text?: string
  level?: string
  kind?: string
  ttl_ms?: null | number
  key?: string
  id?: string
  /** Full text behind a short `text` (the low-disk auto-prune question): the toast's expandable body. */
  detail?: string
  /** On `notification.clear`, what ended (`NotificationClearPayload.scope`): `session` = this session no
   *  longer needs it; `account` = the account
   *  recovered. Absent (an older gateway): the notice is withdrawn outright. */
  scope?: 'account' | 'session' | null
}

/** Who raised (or withdrew) a notice: `backend` is the (connection, profile) scope key. */
export interface NoticeOwner {
  backend: string
  sessionId: null | string
}

/** A scoped `notification.clear`: what ended, and whose frame said so. */
export interface NoticeEnding {
  owner: NoticeOwner
  scope: 'account' | 'session'
}

// One toast per notice key is shown account-wide, so it can stand for many owners at once: per key, per
// backend, the sessions whose `notification.show` raised it (a show without a session claims as NO_SESSION).
// The toast is dismissed only when no owner remains. A session clear drops that one session (a session clear
// naming no session drops nothing); an account clear drops every owner of ITS backend, never another
// backend's; a replacement show of the same key only adds its owner. Entries live only while the toast does
// (its onDismiss drops them: a clear, its ttl, the user closing it), so the map stays small.
const NO_SESSION = '\u0000'
const noticeOwners = new Map<string, Map<string, Set<string>>>()

function claimNotice(id: string, owner: NoticeOwner | undefined): void {
  const backends = noticeOwners.get(id) ?? new Map<string, Set<string>>()
  const backend = owner?.backend ?? ''
  const sessions = backends.get(backend) ?? new Set<string>()

  sessions.add(owner?.sessionId || NO_SESSION)
  backends.set(backend, sessions)
  noticeOwners.set(id, backends)
}

/** Drop the claims `ending` withdraws; true when the notice still has an owner. */
function releaseNotice(backends: Map<string, Set<string>>, { owner, scope }: NoticeEnding): boolean {
  if (scope === 'account') {
    backends.delete(owner.backend)
  } else if (owner.sessionId) {
    const sessions = backends.get(owner.backend)

    sessions?.delete(owner.sessionId)

    if (sessions?.size === 0) {
      backends.delete(owner.backend)
    }
  }

  return backends.size > 0
}

const LEVEL_TO_TOAST_KIND: Record<string, NotificationKind> = {
  error: 'error',
  info: 'info',
  success: 'success',
  warn: 'warning'
}

// The severity glyphs the Python notice policy prefixes (`•` `⚠` `✕`/`✗` `✓`),
// optionally with a variation selector, plus trailing space. Stripped for the
// desktop toast because the toast already renders a kind icon.
const LEADING_GLYPH = /^[•⚠✕✗✓]\uFE0F?\s*/u

/** Drop a single leading severity glyph so the toast doesn't double up on it. */
export function stripGlyph(text: string): string {
  return text.replace(LEADING_GLYPH, '')
}

/**
 * Map an agent notice to a toast input, or `null` when it carries no text.
 *
 * Pure and side-effect free so it can be unit-tested directly. The mapping is
 * the whole contract:
 * - `level` → toast kind (info/warn/error/success, warn→warning).
 * - `sticky` → `durationMs: 0` (persists); `ttl` → `durationMs: ttl_ms`.
 * - the notice `key` doubles as the toast `id`, so re-emitting the same key
 *   REPLACES the prior toast
 *   instead of stacking, and a key-matched `notification.clear` can dismiss it.
 */
export function noticeToToast(payload: AgentNoticePayload | undefined): NotificationInput | null {
  const text = payload?.text?.trim()

  if (!text) {
    return null
  }

  const isTtl = payload?.kind === 'ttl'
  const ttl = typeof payload?.ttl_ms === 'number' && payload.ttl_ms > 0 ? payload.ttl_ms : undefined

  // The Python notice text packs a trailing detail after a middot
  // (`… · detail`). On one CLI/TUI
  // status line that reads fine, but the toast follows the title-plus-description
  // convention (Sonner/shadcn): the primary status is the message and the detail
  // drops to a muted second line, instead of inlining a `·` separator.
  const [primary, meta] = splitMeta(stripGlyph(text))

  return {
    // sticky → 0 (never auto-dismiss); ttl with a ttl_ms → that value; a ttl
    // without a usable ttl_ms falls back to notify()'s per-kind default.
    durationMs: isTtl ? ttl : 0,
    id: payload?.key || payload?.id,
    kind: LEVEL_TO_TOAST_KIND[payload?.level ?? 'info'] ?? 'info',
    message: primary,
    meta,
    ...(payload?.detail?.trim() ? { detail: payload.detail.trim() } : {})
  }
}

/**
 * Split a notice line into its primary status and a trailing detail on the first
 * ` · ` (space-middot-space). No middot → the whole line is the primary and
 * there's no meta.
 */
export function splitMeta(text: string): [primary: string, meta: string | undefined] {
  const at = text.indexOf(' · ')

  if (at === -1) {
    return [text, undefined]
  }

  return [text.slice(0, at), text.slice(at + 3) || undefined]
}

/** Render a `notification.show` notice as a toast (no-op when it has no text); `owner` is the raising session. */
export function showAgentNotice(payload: AgentNoticePayload | undefined, owner?: NoticeOwner): void {
  const toast = noticeToToast(payload)

  if (!toast) {
    return
  }

  const id = toast.id

  if (!id) {
    notify(toast)

    return
  }

  claimNotice(id, owner)
  notify({ ...toast, onDismiss: () => noticeOwners.delete(id) })
}

/**
 * Withdraw what a `notification.clear` ended (the notice `key` is the toast
 * id). `ending` absent (an older gateway's unscoped clear): dismiss outright.
 * Scoped: drop the claims it names, and dismiss once no owner remains.
 */
export function clearAgentNotice(key: string | undefined, ending?: NoticeEnding): void {
  if (!key || (ending?.scope === 'session' && !ending.owner.sessionId)) {
    return
  }

  const backends = noticeOwners.get(key)

  if (ending && backends && releaseNotice(backends, ending)) {
    return
  }

  noticeOwners.delete(key) // also on the toast's onDismiss; a clear for a toast already gone has no hook to run
  dismissNotification(key)
}
