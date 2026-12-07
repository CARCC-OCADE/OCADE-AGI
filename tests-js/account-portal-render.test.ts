// @vitest-environment jsdom
import { expect, test, vi } from 'vitest'

import { computerCard, renderUsage } from '../apps/account-portal/render'
import type { Computer, UsageView } from '../apps/account-portal/view'

function page(): Document {
  document.body.innerHTML = '<p id="plan"></p><section id="usage" hidden><div id="windows"></div></section>'

  return document
}

test('usage cards show percentage used and left with a reset time, and mark independent allowances unlimited', () => {
  const view: UsageView = { plan: 'pro', unlimited: false, windows: [
    { kind: 'online_session', unlimited: false, usedPercentage: 12.5, remainingPercentage: 87.5, resetsAt: '2026-12-07T19:00:00Z' },
    { kind: 'offline_session', unlimited: true, resetsAt: '2026-12-07T19:00:00Z' }
  ] }

  renderUsage(page(), view)
  const text = document.getElementById('windows')!.textContent!
  expect(text).toContain('87.5% left')
  expect(text).toContain('12.5% used')
  expect(text).toContain('Resets')
  expect(text).toContain('Unlimited')
  expect(document.querySelectorAll('progress')).toHaveLength(1)
  expect(document.getElementById('usage')!.hidden).toBe(false)
  expect(document.getElementById('plan')!.textContent).toContain('₹1,888')
  expect(text).not.toMatch(/\b\d+\s*\/\s*\d+\b/)
})

test('an out-of-range percentage fails rendering instead of showing a wrong number', () => {
  const view: UsageView = { plan: 'free', unlimited: false, windows: [
    { kind: 'chat_session', unlimited: false, usedPercentage: 140, remainingPercentage: -40, resetsAt: '2026-12-07T19:00:00Z' }
  ] }

  expect(() => renderUsage(page(), view)).toThrow()
})

test('a revoked computer offers no revoke button; an active one delegates revocation', () => {
  const base: Computer = { id: 'a', name: 'Work laptop', platform: 'win32', kind: 'agent', softwareVersion: '1.2', createdAt: '2026-12-01T00:00:00Z',
    lastSeenAt: '2026-12-07T11:59:30Z', revokedAt: null }

  const now = Date.parse('2026-12-07T12:00:00Z')
  const onRevoke = vi.fn()
  const active = computerCard(document, base, now, onRevoke)
  expect(active.textContent).toContain('Online')
  active.querySelector('button')!.click()
  expect(onRevoke).toHaveBeenCalledOnce()
  const revoked = computerCard(document, { ...base, revokedAt: '2026-12-07T11:00:00Z' }, now, onRevoke)
  expect(revoked.textContent).toContain('Revoked')
  expect(revoked.querySelector('button')).toBeNull()
})
