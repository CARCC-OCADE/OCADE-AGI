import { describe, expect, it } from 'vitest'

import type { ConnectionTarget } from '@/store/connection-request'

import { type AccountOperation, accountOperationFor, retryable, withOpenSignIns } from './account-operations'

const operation = (opId: string, scope: AccountOperation['scope'], settled = false): AccountOperation => ({
  connectors: ['gmail'],
  deadlineAt: 1_800_000_000,
  opId,
  reconnect: false,
  scope,
  seq: 0,
  settled,
  settledBy: null,
  targets: []
})

describe('accountOperationFor', () => {
  it('answers only with an operation started in the same profile scope', () => {
    const operations = {
      a: operation('a', 'work-profile'),
      b: operation('b', { connectionId: 'remote', profile: 'home' })
    }

    expect(accountOperationFor(operations, 'gmail', 'work-profile')?.opId).toBe('a')
    expect(accountOperationFor(operations, 'gmail', { connectionId: 'remote', profile: 'home' })?.opId).toBe('b')
    expect(accountOperationFor(operations, 'gmail', 'other')).toBeNull()
  })

  it('treats a bare profile and the same profile pinned to the active connection as one scope', () => {
    const operations = { a: operation('a', 'home') }

    expect(accountOperationFor(operations, 'gmail', { connectionId: 'local', profile: 'home' })?.opId).toBe('a')
  })
})

describe('withOpenSignIns', () => {
  const rows = [{ connected: false, enabled: true, slug: 'gmail' }]

  it('marks an app only while its own scope has the sign-in open', () => {
    const open = { a: operation('a', 'home') }

    expect(withOpenSignIns(rows, open, 'home')[0]?.signingIn).toBe(true)
    expect(withOpenSignIns(rows, open, 'other')[0]?.signingIn).toBe(false)
    expect(withOpenSignIns(rows, { a: operation('a', 'home', true) }, 'home')[0]?.signingIn).toBe(false)
  })
})

describe('retryable', () => {
  const withTarget = (state: ConnectionTarget['state'], settled = false): AccountOperation => ({
    ...operation('a', 'home', settled),
    targets: [
      {
        action: 'reconnect',
        connectUrl: null,
        connectionId: 'ca_new',
        detail: '',
        discoveryError: null,
        instructions: null,
        kind: 'connector',
        name: 'gmail',
        requiredEnv: [],
        state,
        tools: []
      }
    ]
  })

  it('lets a failed or expired sign-in run again, and nothing else', () => {
    expect(retryable(withTarget('failed'))).toBe(true)
    expect(retryable(withTarget('expired'))).toBe(true)
    expect(retryable(withTarget('initiated'))).toBe(false)
    expect(retryable(withTarget('failed', true))).toBe(false)
    expect(retryable(null)).toBe(false)
  })
})
