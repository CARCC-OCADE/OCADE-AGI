/**
 * In-memory adapters for every port. Used by the tests and by the `--demo`
 * mode of main.ts. Nothing here touches the network, disk or a real engine.
 */

import type {
  Channel,
  ChannelState,
  Clock,
  CredentialStore,
  DeviceCodeGrant,
  DeviceCredential,
  EngineLauncher,
  PairingApi,
  PollResult,
} from './ports.ts'

/** Manual clock. `advance` fires due timers in order and lets their promise chains settle. */
export interface FakeClock extends Clock {
  advance(ms: number): Promise<void>
  pendingTimers(): number
}

export function createFakeClock(startAt = 0): FakeClock {
  let time = startAt
  let seq = 0
  const timers = new Map<number, Timer>()

  type Timer = { readonly at: number; readonly callback: () => void }
  const nextDue = (until: number): [number, Timer] | undefined => {
    let due: [number, Timer] | undefined
    for (const entry of timers) {
      if (entry[1].at <= until && (due === undefined || entry[1].at < due[1].at)) {
        due = entry
      }
    }
    return due
  }

  const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

  return {
    now: () => time,
    setTimeout(callback, ms) {
      seq += 1
      timers.set(seq, { at: time + ms, callback })
      return seq
    },
    clearTimeout(handle) {
      timers.delete(handle as number)
    },
    async advance(ms) {
      const end = time + ms
      for (let due = nextDue(end); due !== undefined; due = nextDue(end)) {
        timers.delete(due[0])
        time = due[1].at
        due[1].callback()
        await settle()
      }
      time = end
      await settle()
    },
    pendingTimers: () => timers.size,
  }
}

export const FAKE_DEVICE_CODE = 'dc_FAKE_DEVICE_CODE'
export const FAKE_TOKEN = 'tok_FAKE_DEVICE_TOKEN'

export interface FakePairingApiOptions {
  /** Poll answers in order. Once exhausted, every poll answers `pending`. */
  readonly polls?: readonly PollResult[]
  readonly expiresInMs?: number
  readonly intervalMs?: number
  readonly requestFails?: boolean
  readonly revokeFails?: boolean
}

export interface FakePairingApi {
  readonly api: PairingApi
  readonly requests: { count: number }
  readonly polledCodes: string[]
  readonly revokedTokens: string[]
}

export function createFakePairingApi(options: FakePairingApiOptions = {}): FakePairingApi {
  const script = [...(options.polls ?? [])]
  const polledCodes: string[] = []
  const revokedTokens: string[] = []
  const requests = { count: 0 }
  const grant: DeviceCodeGrant = {
    deviceCode: FAKE_DEVICE_CODE,
    userCode: 'ABCD-1234',
    verificationUri: 'https://example.invalid/pair',
    expiresInMs: options.expiresInMs ?? 600_000,
    intervalMs: options.intervalMs ?? 5_000,
  }
  const api: PairingApi = {
    async requestDeviceCode() {
      requests.count += 1
      if (options.requestFails) {
        throw new Error('network down')
      }
      return grant
    },
    async pollDeviceToken(deviceCode) {
      polledCodes.push(deviceCode)
      return script.shift() ?? { status: 'pending' }
    },
    async revokeDevice(token) {
      revokedTokens.push(token)
      if (options.revokeFails) {
        throw new Error('revoke endpoint down')
      }
    },
  }
  return { api, requests, polledCodes, revokedTokens }
}

/** The credential an approved poll returns in fakes. */
export const FAKE_APPROVAL: PollResult = {
  status: 'approved',
  credential: { deviceId: 'dev_fake_1', token: FAKE_TOKEN },
}

export interface MemoryCredentialStore extends CredentialStore {
  value: DeviceCredential | null
}

export function createMemoryCredentialStore(initial: DeviceCredential | null = null): MemoryCredentialStore {
  const store: MemoryCredentialStore = {
    value: initial,
    async load() {
      return store.value
    },
    async save(credential) {
      store.value = credential
    },
    async clear() {
      store.value = null
    },
  }
  return store
}

export interface FakeEngine extends EngineLauncher {
  readonly starts: { count: number }
  readonly stops: { count: number }
}

export function createFakeEngine(options: { readonly startError?: string } = {}): FakeEngine {
  const starts = { count: 0 }
  const stops = { count: 0 }
  return {
    starts,
    stops,
    async start() {
      starts.count += 1
      if (options.startError !== undefined) {
        throw new Error(options.startError)
      }
    },
    async stop() {
      stops.count += 1
    },
  }
}

export interface FakeChannel extends Channel {
  readonly connectedTokens: string[]
  readonly disconnects: { count: number }
  /** Simulates the adapter reporting a state change on the most recent connection. */
  emit(state: ChannelState): void
}

/** Reports `online` as soon as it is asked to connect. */
export function createFakeChannel(): FakeChannel {
  const connectedTokens: string[] = []
  const disconnects = { count: 0 }
  let latest: ((state: ChannelState) => void) | null = null
  return {
    connectedTokens,
    disconnects,
    emit(state) {
      latest?.(state)
    },
    async connect(token, onState) {
      connectedTokens.push(token)
      latest = onState
      onState('online')
    },
    async disconnect() {
      disconnects.count += 1
    },
  }
}
