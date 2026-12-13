/**
 * Wire parsing for the RFC 8628 device-code pairing grant.
 *
 * The HTTP adapter feeds raw JSON replies through these functions. Input is parsed here, where it
 * enters, into the frozen shapes declared in ports.ts. Anything that does not match comes back as
 * null, so the caller refuses it rather than act on it. Unknown keys are refused, not ignored.
 *
 * Single use and the code's lifetime are enforced by the server. The client refuses grants whose
 * lifetime or poll interval falls outside the bounds below, and the pairing reducer stops polling
 * once the grant's `expiresInMs` runs out.
 */

import type { DeviceCodeGrant, DeviceCredential, PollResult } from './ports.ts'

/** A device grant is refused if the server keeps its codes longer than this (seconds). */
export const DEVICE_GRANT_MAX_LIFETIME_S = 900

/** RFC 8628 minimum poll interval (seconds); a server answer below it is refused. */
export const DEVICE_GRANT_MIN_INTERVAL_S = 5

/** The only origin a device grant may send the user to. */
export const COMPANION_ORIGIN = 'https://ocade.in'

const USER_CODE = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/
const SECRET = /^[A-Za-z0-9._~+/-]{32,512}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const GRANT_KEYS = ['device_code', 'user_code', 'verification_uri', 'expires_in', 'interval'] as const
const TOKEN_KEYS = ['device_id', 'account_id', 'access_token'] as const

/** RFC 8628 section 3.5 error vocabulary, mapped onto the reducer's poll results. */
const DEVICE_ERRORS: Readonly<Record<string, 'pending' | 'slow_down' | 'denied' | 'expired'>> = {
  authorization_pending: 'pending',
  slow_down: 'slow_down',
  access_denied: 'denied',
  expired_token: 'expired',
}

type Plain = Record<string, unknown>

function isPlain(value: unknown): value is Plain {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasExactKeys(value: Plain, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}

function isBoundedInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

/**
 * Parses the device-authorization answer (RFC 8628 section 3.2). The verification URI must be an
 * https URL on the production origin; the lifetime and interval must sit inside the client's bounds.
 */
export function parseDeviceCodeGrant(value: unknown): DeviceCodeGrant | null {
  if (!isPlain(value) || !hasExactKeys(value, GRANT_KEYS)) { return null }

  const { device_code, user_code, verification_uri, expires_in, interval } = value

  if (typeof device_code !== 'string' || !SECRET.test(device_code)) { return null }

  if (typeof user_code !== 'string' || !USER_CODE.test(user_code)) { return null }

  if (typeof verification_uri !== 'string') { return null }

  let uri: URL

  try {
    uri = new URL(verification_uri)
  } catch {
    return null
  }

  if (uri.protocol !== 'https:' || uri.origin !== COMPANION_ORIGIN) { return null }

  if (!isBoundedInteger(expires_in, 1, DEVICE_GRANT_MAX_LIFETIME_S)) { return null }

  if (!isBoundedInteger(interval, DEVICE_GRANT_MIN_INTERVAL_S, Number.MAX_SAFE_INTEGER)) { return null }

  return Object.freeze({
    deviceCode: device_code,
    userCode: user_code,
    verificationUri: uri.toString(),
    expiresInMs: expires_in * 1000,
    intervalMs: interval * 1000,
  })
}

/**
 * Maps one device-token poll. A 200 must carry exactly this shape with well-formed ids and token,
 * and becomes an approval. An RFC 8628 error maps to its poll result. Anything else is not a state
 * the companion may act on, so it is null.
 */
export function parseDeviceTokenPoll(status: number, value: unknown): PollResult | null {
  if (!isPlain(value)) { return null }

  if (status === 200) {
    if (!hasExactKeys(value, TOKEN_KEYS)) { return null }

    const { device_id, account_id, access_token } = value

    if (typeof device_id !== 'string' || !UUID.test(device_id)) { return null }

    if (typeof account_id !== 'string' || !UUID.test(account_id)) { return null }

    if (typeof access_token !== 'string' || !SECRET.test(access_token)) { return null }

    const credential: DeviceCredential = Object.freeze({ deviceId: device_id, token: access_token })

    return { status: 'approved', credential }
  }

  const error = value.error
  const mapped = typeof error === 'string' && Object.hasOwn(DEVICE_ERRORS, error) ? DEVICE_ERRORS[error] : undefined

  return mapped === undefined ? null : { status: mapped }
}
