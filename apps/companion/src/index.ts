/**
 * Public surface of the Standalone Companion. Other agents and the desktop app
 * import only from here. Everything else under src/ is internal.
 * See ../ARCHITECTURE.md for the contract and its stability rules.
 */

export { createCompanion } from './companion.ts'
export type { CommandResult, Companion, CompanionDeps, StatusListener } from './companion.ts'

export { STATUS_SCHEMA_VERSION } from './status.ts'
export type { CompanionStatus, EngineState, EngineView, LifecycleState } from './status.ts'

export { SLOW_DOWN_STEP_MS, reducePairing } from './pairing.ts'
export type { PairingEvent, PairingFailure, PairingState, PairingStep } from './pairing.ts'

export type {
  Channel,
  ChannelState,
  Clock,
  CredentialStore,
  DeviceCodeGrant,
  DeviceCredential,
  EngineLauncher,
  PairingApi,
  PollResult,
  TrayPort,
} from './ports.ts'

export { buildTrayMenu, runTrayAction } from './tray.ts'
export type { TrayAction, TrayItem, TrayMenu } from './tray.ts'
