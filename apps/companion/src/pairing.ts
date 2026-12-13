/**
 * Pairing state machine: a pure reducer `(state, event, now) -> step`.
 *
 * Models the RFC 8628 device-authorization grant, the same shape that
 * `ocade_cli/auth_device_flow.py` polls for the Nous and xAI logins. This is
 * device pairing of a computer to an account. It is NOT `gateway/pairing.py`,
 * which pairs chat-platform DM users.
 *
 * The reducer never touches the network or the clock. Callers pass `now`.
 * Invalid events return the same state with `rejected: true`, so a stale poll
 * result arriving after a Disconnect is dropped by construction.
 */

/** RFC 8628 section 3.5: each `slow_down` adds five seconds to the poll interval. */
export const SLOW_DOWN_STEP_MS = 5_000

export type PairingFailure = 'denied' | 'expired' | 'transport'

export type PairingState =
  | { readonly kind: 'unpaired' }
  | { readonly kind: 'requesting' }
  | {
      readonly kind: 'awaiting_approval'
      readonly userCode: string
      readonly verificationUri: string
      /** Absolute epoch ms, computed by the reducer from `now` + expiresInMs. */
      readonly expiresAt: number
      readonly intervalMs: number
    }
  | { readonly kind: 'paired'; readonly deviceId: string }
  | { readonly kind: 'failed'; readonly reason: PairingFailure }

export type PairingEvent =
  | { readonly type: 'PAIR_REQUESTED' }
  | {
      readonly type: 'DEVICE_CODE_ISSUED'
      readonly userCode: string
      readonly verificationUri: string
      readonly expiresInMs: number
      readonly intervalMs: number
    }
  | { readonly type: 'REQUEST_FAILED' }
  | { readonly type: 'TICK' }
  | { readonly type: 'POLL_PENDING' }
  | { readonly type: 'POLL_SLOW_DOWN' }
  | { readonly type: 'POLL_APPROVED'; readonly deviceId: string }
  | { readonly type: 'POLL_DENIED' }
  | { readonly type: 'POLL_EXPIRED' }
  | { readonly type: 'RESTORED'; readonly deviceId: string }
  | { readonly type: 'CANCEL' }
  | { readonly type: 'DISCONNECT' }

export interface PairingStep {
  readonly state: PairingState
  readonly rejected: boolean
}

type Kind = PairingState['kind']
type EventType = PairingEvent['type']
type StateOf<K extends Kind> = Extract<PairingState, { kind: K }>
type EventOf<T extends EventType> = Extract<PairingEvent, { type: T }>
type Table<S extends PairingState> = {
  [T in EventType]?: (state: S, event: EventOf<T>, now: number) => PairingState
}
type AnyHandler = (state: PairingState, event: PairingEvent, now: number) => PairingState

const UNPAIRED: PairingState = { kind: 'unpaired' }
const REQUESTING: PairingState = { kind: 'requesting' }
const failed = (reason: PairingFailure): PairingState => ({ kind: 'failed', reason })

// One table per state. Absent (state, event) pairs are illegal and come back rejected.
const PAIRING_TABLE: { readonly [K in Kind]: Table<StateOf<K>> } = {
  unpaired: {
    PAIR_REQUESTED: () => REQUESTING,
    RESTORED: (_state, event) => ({ kind: 'paired', deviceId: event.deviceId }),
  },
  requesting: {
    DEVICE_CODE_ISSUED: (_state, event, now) => ({
      kind: 'awaiting_approval',
      userCode: event.userCode,
      verificationUri: event.verificationUri,
      expiresAt: now + event.expiresInMs,
      intervalMs: event.intervalMs,
    }),
    REQUEST_FAILED: () => failed('transport'),
    CANCEL: () => UNPAIRED,
    DISCONNECT: () => UNPAIRED,
  },
  awaiting_approval: {
    TICK: (state, _event, now) => (now >= state.expiresAt ? failed('expired') : state),
    POLL_PENDING: (state) => state,
    POLL_SLOW_DOWN: (state) => ({ ...state, intervalMs: state.intervalMs + SLOW_DOWN_STEP_MS }),
    POLL_APPROVED: (_state, event) => ({ kind: 'paired', deviceId: event.deviceId }),
    POLL_DENIED: () => failed('denied'),
    POLL_EXPIRED: () => failed('expired'),
    CANCEL: () => UNPAIRED,
    DISCONNECT: () => UNPAIRED,
  },
  paired: {
    DISCONNECT: () => UNPAIRED,
  },
  failed: {
    PAIR_REQUESTED: () => REQUESTING,
    DISCONNECT: () => UNPAIRED,
  },
}

export function reducePairing(state: PairingState, event: PairingEvent, now: number): PairingStep {
  // Each state's table is typed for its own kind; dispatch by runtime kind needs this one widening.
  const handlers = PAIRING_TABLE[state.kind] as Partial<Record<EventType, AnyHandler>>
  const handler = handlers[event.type]
  if (handler === undefined) {
    return { state, rejected: true }
  }
  return { state: handler(state, event, now), rejected: false }
}
