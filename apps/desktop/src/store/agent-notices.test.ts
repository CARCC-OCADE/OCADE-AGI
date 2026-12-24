import { beforeEach, expect, test } from 'vitest'

import {
  type AgentNoticePayload,
  clearAgentNotice,
  noticeToToast,
  showAgentNotice,
  splitMeta
} from './agent-notices'
import { $notifications, clearNotifications } from './notifications'

function notice(overrides: Partial<AgentNoticePayload> = {}): AgentNoticePayload {
  return {
    key: 'disk.low',
    kind: 'sticky',
    level: 'info',
    text: '• Disk space is running low',
    ...overrides
  }
}

beforeEach(() => {
  clearNotifications()
})

// ── noticeToToast: the whole mapping contract ────────────────────────────────

test('drops a notice with no text', () => {
  expect(noticeToToast(undefined)).toBeNull()
  expect(noticeToToast({ text: '' })).toBeNull()
  expect(noticeToToast({ text: '   ' })).toBeNull()
})

test('level maps to toast kind (warn → warning)', () => {
  expect(noticeToToast(notice({ level: 'info' }))?.kind).toBe('info')
  expect(noticeToToast(notice({ level: 'warn' }))?.kind).toBe('warning')
  expect(noticeToToast(notice({ level: 'error' }))?.kind).toBe('error')
  expect(noticeToToast(notice({ level: 'success' }))?.kind).toBe('success')
})

test('unknown / missing level falls back to info', () => {
  expect(noticeToToast({ text: 'x', level: 'bogus' })?.kind).toBe('info')
  expect(noticeToToast({ text: 'x' })?.kind).toBe('info')
})

test('sticky notices never auto-dismiss', () => {
  expect(noticeToToast(notice({ kind: 'sticky' }))?.durationMs).toBe(0)
})

test('ttl notice carries its ttl_ms as the duration', () => {
  const toast = noticeToToast({
    key: 'disk.recovered',
    kind: 'ttl',
    level: 'success',
    text: '✓ restored',
    ttl_ms: 8000
  })

  expect(toast?.durationMs).toBe(8000)
})

test('ttl notice without a usable ttl_ms defers to notify()’s default', () => {
  expect(noticeToToast({ text: 'x', kind: 'ttl' })?.durationMs).toBeUndefined()
  expect(noticeToToast({ text: 'x', kind: 'ttl', ttl_ms: 0 })?.durationMs).toBeUndefined()
})

test('the notice key is the toast id, falling back to id', () => {
  expect(noticeToToast(notice({ key: 'disk.low' }))?.id).toBe('disk.low')
  expect(noticeToToast({ text: 'x', id: 'n1', key: undefined })?.id).toBe('n1')
})

test('the leading severity glyph is stripped from the toast message', () => {
  // The toast renders a kind icon, so the message must not double up on a glyph.
  expect(noticeToToast(notice())?.message).toBe('Disk space is running low')
  expect(noticeToToast(notice({ level: 'error', text: '✕ Session storage is paused' }))?.message).toBe('Session storage is paused')
  expect(noticeToToast(notice({ level: 'success', text: '✓ Session storage is back' }))?.message).toBe(
    'Session storage is back'
  )
})

test('the trailing "· detail" is split off as a secondary meta line, not inlined', () => {
  // Detail-carrying notices split on the first ` · `.
  const paused = noticeToToast({
    key: 'session.storage',
    level: 'error',
    text: '✕ Session storage is paused · run /sessions prune to free space'
  })

  expect(paused?.message).toBe('Session storage is paused')
  expect(paused?.meta).toBe('run /sessions prune to free space')

  const update = noticeToToast({ key: 'update.ready', level: 'info', text: '• Update ready · restart to use it' })
  expect(update?.message).toBe('Update ready')
  expect(update?.meta).toBe('restart to use it')

  // A line with no middot → whole line is the message, no meta.
  const plain = noticeToToast(notice())
  expect(plain?.message).toBe('Disk space is running low')
  expect(plain?.meta).toBeUndefined()
})

test('splitMeta splits on the first space-middot-space only', () => {
  expect(splitMeta('Session storage is paused · run /sessions prune to free space')).toEqual([
    'Session storage is paused',
    'run /sessions prune to free space'
  ])
  expect(splitMeta('Update ready · restart to use it')).toEqual(['Update ready', 'restart to use it'])
  expect(splitMeta('Session storage is back')).toEqual(['Session storage is back', undefined])
  // Interior middots after the first split stay in the meta.
  expect(splitMeta('a · b · c')).toEqual(['a', 'b · c'])
})

// ── show / clear: rendered through the notifications store ────────────────────

test('showAgentNotice renders a toast; empty text is a no-op', () => {
  showAgentNotice(notice())
  expect($notifications.get()).toHaveLength(1)
  expect($notifications.get()[0]?.id).toBe('disk.low')

  showAgentNotice({ text: '' })
  expect($notifications.get()).toHaveLength(1)
})

test('re-emitting the same key replaces the toast instead of stacking (low → lower → lowest)', () => {
  showAgentNotice(notice({ level: 'info', text: '• 10 GB of disk space left' }))
  showAgentNotice(notice({ level: 'warn', text: '⚠ 5 GB of disk space left' }))
  showAgentNotice(notice({ level: 'warn', text: '⚠ 1 GB of disk space left' }))

  const toasts = $notifications.get().filter(item => item.id === 'disk.low')
  expect(toasts).toHaveLength(1)
  expect(toasts[0]?.message).toBe('1 GB of disk space left')
  expect(toasts[0]?.kind).toBe('warning')
})

test('clearAgentNotice dismisses only the matching key', () => {
  showAgentNotice(notice())
  showAgentNotice({ key: 'session.storage', kind: 'sticky', level: 'error', text: '✕ paused' })
  expect($notifications.get()).toHaveLength(2)

  clearAgentNotice('disk.low')
  const ids = $notifications.get().map(item => item.id)
  expect(ids).toContain('session.storage')
  expect(ids).not.toContain('disk.low')

  clearAgentNotice(undefined)
  expect($notifications.get()).toHaveLength(1)
})
