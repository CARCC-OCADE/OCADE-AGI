import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { type PairingEvent, type PairingState, reducePairing, SLOW_DOWN_STEP_MS } from './pairing.ts'

const UNPAIRED: PairingState = { kind: 'unpaired' }
const ISSUED: PairingEvent = {
  type: 'DEVICE_CODE_ISSUED',
  userCode: 'ABCD-1234',
  verificationUri: 'https://example.invalid/pair',
  expiresInMs: 600_000,
  intervalMs: 5_000,
}

function step(state: PairingState, event: PairingEvent, now = 0): PairingState {
  const result = reducePairing(state, event, now)
  assert.equal(result.rejected, false, `expected ${event.type} to be accepted from ${state.kind}`)
  return result.state
}

function awaitingAt(now: number): PairingState {
  return step(step(UNPAIRED, { type: 'PAIR_REQUESTED' }, now), ISSUED, now)
}

describe('pairing reducer', () => {
  it('walks the happy path to paired', () => {
    const awaiting = awaitingAt(1_000)
    assert.deepEqual(awaiting, {
      kind: 'awaiting_approval',
      userCode: 'ABCD-1234',
      verificationUri: 'https://example.invalid/pair',
      expiresAt: 601_000,
      intervalMs: 5_000,
    })
    assert.deepEqual(step(awaiting, { type: 'POLL_APPROVED', deviceId: 'dev_1' }), { kind: 'paired', deviceId: 'dev_1' })
  })

  it('keeps waiting on authorization_pending', () => {
    const awaiting = awaitingAt(0)
    assert.equal(step(awaiting, { type: 'POLL_PENDING' }), awaiting)
  })

  it('expires by the injected clock and never by wall time', () => {
    const awaiting = awaitingAt(0)
    assert.equal(step(awaiting, { type: 'TICK' }, 599_999), awaiting)
    assert.deepEqual(step(awaiting, { type: 'TICK' }, 600_000), { kind: 'failed', reason: 'expired' })
  })

  it('grows the poll interval by the RFC 8628 step on each slow_down', () => {
    const once = step(awaitingAt(0), { type: 'POLL_SLOW_DOWN' })
    const twice = step(once, { type: 'POLL_SLOW_DOWN' })
    assert.equal(once.kind === 'awaiting_approval' && once.intervalMs, 5_000 + SLOW_DOWN_STEP_MS)
    assert.equal(twice.kind === 'awaiting_approval' && twice.intervalMs, 5_000 + 2 * SLOW_DOWN_STEP_MS)
  })

  it('fails with denied when the user refuses', () => {
    assert.deepEqual(step(awaitingAt(0), { type: 'POLL_DENIED' }), { kind: 'failed', reason: 'denied' })
  })

  it('fails with expired when the server reports the code expired', () => {
    assert.deepEqual(step(awaitingAt(0), { type: 'POLL_EXPIRED' }), { kind: 'failed', reason: 'expired' })
  })

  it('returns to unpaired on Disconnect from paired and from awaiting approval', () => {
    assert.deepEqual(step({ kind: 'paired', deviceId: 'dev_1' }, { type: 'DISCONNECT' }), UNPAIRED)
    assert.deepEqual(step(awaitingAt(0), { type: 'DISCONNECT' }), UNPAIRED)
  })

  it('allows a retry after failure', () => {
    assert.deepEqual(step({ kind: 'failed', reason: 'transport' }, { type: 'PAIR_REQUESTED' }), { kind: 'requesting' })
  })

  it('records a transport failure when the device code request fails', () => {
    const requesting = step(UNPAIRED, { type: 'PAIR_REQUESTED' })
    assert.deepEqual(step(requesting, { type: 'REQUEST_FAILED' }), { kind: 'failed', reason: 'transport' })
  })

  it('rejects events that are illegal in the current state and returns that state unchanged', () => {
    const paired: PairingState = { kind: 'paired', deviceId: 'dev_1' }
    for (const [state, event] of [
      [UNPAIRED, { type: 'POLL_APPROVED', deviceId: 'dev_1' }],
      [UNPAIRED, { type: 'TICK' }],
      [paired, { type: 'TICK' }],
      [paired, { type: 'POLL_DENIED' }],
      [{ kind: 'requesting' }, { type: 'POLL_PENDING' }],
    ] as const) {
      const result = reducePairing(state, event, 0)
      assert.equal(result.rejected, true, `${event.type} from ${state.kind} must be rejected`)
      assert.equal(result.state, state)
    }
  })

  it('treats a stale poll after Disconnect as rejected, so the credential is never re-adopted', () => {
    const afterDisconnect = step(awaitingAt(0), { type: 'DISCONNECT' })
    assert.equal(reducePairing(afterDisconnect, { type: 'POLL_APPROVED', deviceId: 'dev_1' }, 0).rejected, true)
  })
})
