/**
 * The companion controller: lifecycle, pairing poll loop, channel and engine,
 * glued together behind one command surface and one status snapshot.
 *
 * Every command and every timer-driven poll runs through one serial queue, so a
 * Stop issued during a pending pairing request waits for that request instead of
 * racing it. Each command resolves with `accepted` (the command was legal in the
 * state it found) and the status after it ran. Engine and channel failures are
 * reported in `status.engine` / `status.channel`, not as rejections.
 */

import { type PairingEvent, type PairingState, reducePairing } from './pairing.ts'
import {
  type CompanionStatus,
  type EngineView,
  type LifecycleState,
  STATUS_SCHEMA_VERSION,
} from './status.ts'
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

export interface CompanionDeps {
  readonly clock: Clock
  readonly pairingApi: PairingApi
  readonly credentials: CredentialStore
  readonly engine: EngineLauncher
  readonly channel: Channel
}

export interface CommandResult {
  readonly accepted: boolean
  readonly status: CompanionStatus
}

export type StatusListener = (status: CompanionStatus) => void

export interface Companion {
  getStatus(): CompanionStatus
  /** Returns an unsubscribe function. Listeners run after every change. */
  subscribe(listener: StatusListener): () => void
  start(): Promise<CommandResult>
  pause(): Promise<CommandResult>
  resume(): Promise<CommandResult>
  pair(): Promise<CommandResult>
  disconnect(): Promise<CommandResult>
  /** Stops the engine, closes the channel and cancels pairing. Paired state survives. */
  stop(): Promise<CommandResult>
}

type LifecycleEvent = 'START' | 'ENGINE_UP' | 'ENGINE_FAILED' | 'PAUSE' | 'RESUME' | 'STOP' | 'STOPPED'

// Lifecycle transitions. A missing (state, event) pair is an illegal command.
const LIFECYCLE_TABLE: { readonly [S in LifecycleState]: Partial<Record<LifecycleEvent, LifecycleState>> } = {
  stopped: { START: 'starting' },
  starting: { ENGINE_UP: 'running', ENGINE_FAILED: 'stopped', STOP: 'stopping' },
  running: { PAUSE: 'paused', STOP: 'stopping' },
  paused: { RESUME: 'running', STOP: 'stopping' },
  stopping: { STOPPED: 'stopped' },
}

const POLL_EVENT: Record<Exclude<PollResult['status'], 'approved'>, PairingEvent> = {
  pending: { type: 'POLL_PENDING' },
  slow_down: { type: 'POLL_SLOW_DOWN' },
  denied: { type: 'POLL_DENIED' },
  expired: { type: 'POLL_EXPIRED' },
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : 'unknown error')

export function createCompanion(deps: CompanionDeps): Companion {
  let lifecycle: LifecycleState = 'stopped'
  let pairing: PairingState = { kind: 'unpaired' }
  let channel: ChannelState = 'offline'
  let engine: EngineView = { state: 'down', error: null }
  let credential: DeviceCredential | null = null
  let pendingDeviceCode: string | null = null
  let pollTimer: unknown = null
  let updatedAt = deps.clock.now()
  let queue: Promise<unknown> = Promise.resolve()
  const listeners = new Set<StatusListener>()

  const snapshot = (): CompanionStatus =>
    Object.freeze({
      schemaVersion: STATUS_SCHEMA_VERSION,
      lifecycle,
      acceptingWork: lifecycle === 'running',
      pairing,
      channel,
      engine: Object.freeze({ ...engine }),
      updatedAt,
    })

  const emit = (): void => {
    updatedAt = deps.clock.now()
    const status = snapshot()
    for (const listener of listeners) {
      listener(status)
    }
  }

  const setChannel = (state: ChannelState): void => {
    channel = state
    emit()
  }

  const setEngine = (next: EngineView): void => {
    engine = next
    emit()
  }

  const advance = (event: LifecycleEvent): boolean => {
    const next = LIFECYCLE_TABLE[lifecycle][event]
    if (next === undefined) {
      return false
    }
    lifecycle = next
    emit()
    return true
  }

  const applyPairing = (event: PairingEvent): boolean => {
    const step = reducePairing(pairing, event, deps.clock.now())
    if (step.rejected) {
      return false
    }
    pairing = step.state
    emit()
    return true
  }

  const cancelPoll = (): void => {
    if (pollTimer !== null) {
      deps.clock.clearTimeout(pollTimer)
      pollTimer = null
    }
    pendingDeviceCode = null
  }

  // A channel may still report after disconnect() resolves. Callbacks from a superseded
  // connection are ignored, so a late `retrying` cannot overwrite `offline`.
  let channelGeneration = 0

  const connectChannel = async (token: string): Promise<void> => {
    const generation = ++channelGeneration
    const report = (state: ChannelState) => {
      if (generation === channelGeneration) {
        setChannel(state)
      }
    }
    setChannel('connecting')
    await deps.channel.connect(token, report).catch(() => report('offline'))
  }

  const disconnectChannel = async (): Promise<void> => {
    channelGeneration += 1
    await deps.channel.disconnect().catch(() => undefined)
    setChannel('offline')
  }

  const restoreCredential = async (): Promise<void> => {
    credential = await deps.credentials.load()
    if (credential === null) {
      return
    }
    // Already-paired state is kept as is; only an unpaired companion takes the restored identity.
    applyPairing({ type: 'RESTORED', deviceId: credential.deviceId })
    await connectChannel(credential.token)
  }

  const scheduleNextPoll = (): void => {
    if (pairing.kind !== 'awaiting_approval') {
      return
    }
    pollTimer = deps.clock.setTimeout(() => {
      void runSerial(pollOnce)
    }, pairing.intervalMs)
  }

  const acceptApproval = async (approved: DeviceCredential): Promise<void> => {
    credential = approved
    await deps.credentials.save(approved)
    applyPairing({ type: 'POLL_APPROVED', deviceId: approved.deviceId })
    await connectChannel(approved.token)
  }

  const pollOnce = async (): Promise<boolean> => {
    pollTimer = null
    if (pairing.kind !== 'awaiting_approval' || pendingDeviceCode === null) {
      return false
    }
    applyPairing({ type: 'TICK' })
    if (pairing.kind !== 'awaiting_approval') {
      pendingDeviceCode = null
      return true
    }
    // Serial queue: nothing else can change `pairing` while this await is in flight.
    const poll = await deps.pairingApi
      .pollDeviceToken(pendingDeviceCode)
      .catch((): PollResult => ({ status: 'pending' }))
    if (poll.status === 'approved') {
      pendingDeviceCode = null
      await acceptApproval(poll.credential)
      return true
    }
    applyPairing(POLL_EVENT[poll.status])
    if (pairing.kind === 'awaiting_approval') {
      scheduleNextPoll()
    } else {
      pendingDeviceCode = null
    }
    return true
  }

  const startTask = async (): Promise<boolean> => {
    if (!advance('START')) {
      return false
    }
    setEngine({ state: 'starting', error: null })
    try {
      await deps.engine.start()
    } catch (error) {
      advance('ENGINE_FAILED')
      setEngine({ state: 'error', error: errorMessage(error) })
      return true
    }
    setEngine({ state: 'up', error: null })
    advance('ENGINE_UP')
    await restoreCredential()
    return true
  }

  const pairTask = async (): Promise<boolean> => {
    if (lifecycle !== 'running' && lifecycle !== 'paused') {
      return false
    }
    if (!applyPairing({ type: 'PAIR_REQUESTED' })) {
      return false
    }
    let grant: DeviceCodeGrant
    try {
      grant = await deps.pairingApi.requestDeviceCode()
    } catch {
      applyPairing({ type: 'REQUEST_FAILED' })
      return true
    }
    pendingDeviceCode = grant.deviceCode
    applyPairing({
      type: 'DEVICE_CODE_ISSUED',
      userCode: grant.userCode,
      verificationUri: grant.verificationUri,
      expiresInMs: grant.expiresInMs,
      intervalMs: grant.intervalMs,
    })
    scheduleNextPoll()
    return true
  }

  const disconnectTask = async (): Promise<boolean> => {
    if (!applyPairing({ type: 'DISCONNECT' })) {
      return false
    }
    cancelPoll()
    await disconnectChannel()
    const revoke = credential
    credential = null
    // Local wipe first: it must not wait on the network. Revocation is best-effort.
    await deps.credentials.clear()
    if (revoke !== null) {
      await deps.pairingApi.revokeDevice(revoke.token).catch(() => undefined)
    }
    return true
  }

  const stopTask = async (): Promise<boolean> => {
    if (!advance('STOP')) {
      return false
    }
    cancelPoll()
    applyPairing({ type: 'CANCEL' })
    await disconnectChannel()
    await deps.engine.stop().then(
      () => setEngine({ state: 'down', error: null }),
      (error: unknown) => setEngine({ state: 'error', error: errorMessage(error) }),
    )
    advance('STOPPED')
    return true
  }

  const runSerial = (task: () => Promise<boolean>): Promise<CommandResult> => {
    const run = queue.then(async () => {
      const accepted = await task()
      return { accepted, status: snapshot() }
    })
    queue = run.catch(() => undefined)
    return run
  }

  return {
    getStatus: snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start: () => runSerial(startTask),
    pause: () => runSerial(async () => advance('PAUSE')),
    resume: () => runSerial(async () => advance('RESUME')),
    pair: () => runSerial(pairTask),
    disconnect: () => runSerial(disconnectTask),
    stop: () => runSerial(stopTask),
  }
}
