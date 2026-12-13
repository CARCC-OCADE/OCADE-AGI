/**
 * Ports: every side effect the companion performs goes through one of these
 * interfaces. The core (pairing reducer, lifecycle table, controller) imports
 * nothing from Node or Electron, so it runs under plain `node --test` with fakes.
 */

import type { TrayMenu } from './tray.ts'

/** The only secret the companion holds. Lives in the CredentialStore, never in status. */
export interface DeviceCredential {
  readonly deviceId: string
  readonly token: string
}

export interface Clock {
  now(): number
  /** Returns an opaque handle that `clearTimeout` accepts. */
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

/** RFC 8628 section 3.2 device authorization response, normalised to milliseconds. */
export interface DeviceCodeGrant {
  /** Sent back only when polling. Never shown to the user and never in status. */
  readonly deviceCode: string
  /** Short code the user types on the verification page. Safe to show. */
  readonly userCode: string
  readonly verificationUri: string
  readonly expiresInMs: number
  readonly intervalMs: number
}

export type PollResult =
  | { readonly status: 'pending' }
  | { readonly status: 'slow_down' }
  | { readonly status: 'approved'; readonly credential: DeviceCredential }
  | { readonly status: 'denied' }
  | { readonly status: 'expired' }

/** Website-facing pairing API. The HTTP adapter lands with the website endpoints (see ARCHITECTURE.md). */
export interface PairingApi {
  requestDeviceCode(): Promise<DeviceCodeGrant>
  pollDeviceToken(deviceCode: string): Promise<PollResult>
  /** Best-effort server-side revocation. Local wipe does not wait on it succeeding. */
  revokeDevice(token: string): Promise<void>
}

/** OS keychain in production. Must not write the token to a plain config file. */
export interface CredentialStore {
  load(): Promise<DeviceCredential | null>
  save(credential: DeviceCredential): Promise<void>
  clear(): Promise<void>
}

/** Starts and stops the bundled Python engine. `start` rejects when the engine is not ready. */
export interface EngineLauncher {
  start(): Promise<void>
  stop(): Promise<void>
}

/** Connection state of the outbound authenticated channel to the website. */
export type ChannelState = 'offline' | 'connecting' | 'online' | 'retrying'

/**
 * Outbound-only link to the website. The adapter owns reconnects and reports
 * every transition through `onState`. The companion never listens on a port.
 */
export interface Channel {
  connect(token: string, onState: (state: ChannelState) => void): Promise<void>
  disconnect(): Promise<void>
}

/** Renders the tray menu. The Electron adapter and the headless adapter both implement this. */
export interface TrayPort {
  render(menu: TrayMenu): void
  dispose(): void
}
