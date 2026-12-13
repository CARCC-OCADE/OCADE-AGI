/**
 * The status snapshot other surfaces consume (desktop, website, tests).
 *
 * It is plain, frozen, JSON-serialisable data. It never carries a device token
 * or the RFC 8628 device code. Versioned by `schemaVersion`: add fields
 * freely, rename or remove only with a version bump.
 */

import type { PairingState } from './pairing.ts'
import type { ChannelState } from './ports.ts'

export const STATUS_SCHEMA_VERSION = 1 as const

export type LifecycleState = 'stopped' | 'starting' | 'running' | 'paused' | 'stopping'

export type EngineState = 'down' | 'starting' | 'up' | 'error'

export interface EngineView {
  readonly state: EngineState
  /** Sanitised one-line reason for the last failure, or null. */
  readonly error: string | null
}

export interface CompanionStatus {
  readonly schemaVersion: typeof STATUS_SCHEMA_VERSION
  readonly lifecycle: LifecycleState
  /** True only while `running`. Remote work is refused while paused. */
  readonly acceptingWork: boolean
  readonly pairing: PairingState
  readonly channel: ChannelState
  readonly engine: EngineView
  /** Epoch ms of the last change. */
  readonly updatedAt: number
}
