import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { DEVICE_GRANT_MAX_LIFETIME_S, DEVICE_GRANT_MIN_INTERVAL_S, parseDeviceCodeGrant, parseDeviceTokenPoll } from './device-grant.ts'

const DEVICE_CODE = 'dc_'.padEnd(40, 'x')
const DEVICE_ID = '0b6f1f3e-7a2c-4d8e-9f10-2a3b4c5d6e7f'
const ACCOUNT_ID = '1c7e2a4b-8d3f-4e9a-8b21-3c4d5e6f7a8b'
const TOKEN = 'tok_'.padEnd(40, 'y')

function grant(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    device_code: DEVICE_CODE,
    user_code: 'ABCD-EFGH',
    verification_uri: 'https://ocade.in/pair',
    expires_in: 600,
    interval: 5,
    ...overrides,
  }
}

function tokenReply(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { device_id: DEVICE_ID, account_id: ACCOUNT_ID, access_token: TOKEN, ...overrides }
}

describe('parseDeviceCodeGrant', () => {
  it('normalises a well-formed grant to milliseconds and a canonical URI', () => {
    const parsed = parseDeviceCodeGrant(grant())
    assert.deepEqual(parsed, {
      deviceCode: DEVICE_CODE,
      userCode: 'ABCD-EFGH',
      verificationUri: 'https://ocade.in/pair',
      expiresInMs: 600_000,
      intervalMs: 5_000,
    })
    assert.equal(Object.isFrozen(parsed), true)
  })

  it('refuses a verification URI outside the production https origin', () => {
    assert.equal(parseDeviceCodeGrant(grant({ verification_uri: 'https://evil.example/pair' })), null)
    assert.equal(parseDeviceCodeGrant(grant({ verification_uri: 'http://ocade.in/pair' })), null)
    assert.equal(parseDeviceCodeGrant(grant({ verification_uri: 'not a url' })), null)
  })

  it('refuses a lifetime beyond the maximum and a poll interval below the RFC 8628 minimum', () => {
    assert.equal(parseDeviceCodeGrant(grant({ expires_in: DEVICE_GRANT_MAX_LIFETIME_S + 1 })), null)
    assert.notEqual(parseDeviceCodeGrant(grant({ expires_in: DEVICE_GRANT_MAX_LIFETIME_S })), null)
    assert.equal(parseDeviceCodeGrant(grant({ interval: DEVICE_GRANT_MIN_INTERVAL_S - 1 })), null)
    assert.equal(parseDeviceCodeGrant(grant({ expires_in: 0 })), null)
  })

  it('refuses a user code outside the canonical alphabet and shape', () => {
    assert.equal(parseDeviceCodeGrant(grant({ user_code: 'ABCD1234' })), null)
    assert.equal(parseDeviceCodeGrant(grant({ user_code: 'ABCI-EFGH' })), null)
  })

  it('refuses unknown or missing keys instead of ignoring them', () => {
    assert.equal(parseDeviceCodeGrant({ ...grant(), extra: true }), null)
    const { interval: _interval, ...missing } = grant()
    assert.equal(parseDeviceCodeGrant(missing), null)
  })

  it('refuses non-objects', () => {
    assert.equal(parseDeviceCodeGrant(null), null)
    assert.equal(parseDeviceCodeGrant([]), null)
    assert.equal(parseDeviceCodeGrant('grant'), null)
  })
})

describe('parseDeviceTokenPoll', () => {
  it('turns a 200 with exactly the token shape into an approval with a frozen credential', () => {
    const poll = parseDeviceTokenPoll(200, tokenReply())
    assert.deepEqual(poll, { status: 'approved', credential: { deviceId: DEVICE_ID, token: TOKEN } })
  })

  it('refuses a 200 whose ids are malformed or whose keys are not exact', () => {
    assert.equal(parseDeviceTokenPoll(200, tokenReply({ device_id: 'not-a-uuid' })), null)
    assert.equal(parseDeviceTokenPoll(200, tokenReply({ account_id: 'not-a-uuid' })), null)
    assert.equal(parseDeviceTokenPoll(200, tokenReply({ access_token: 'short' })), null)
    assert.equal(parseDeviceTokenPoll(200, { device_id: DEVICE_ID, access_token: TOKEN }), null)
    assert.equal(parseDeviceTokenPoll(200, tokenReply({ extra: 1 })), null)
  })

  it('maps each RFC 8628 error to its poll result', () => {
    assert.deepEqual(parseDeviceTokenPoll(400, { error: 'authorization_pending' }), { status: 'pending' })
    assert.deepEqual(parseDeviceTokenPoll(400, { error: 'slow_down' }), { status: 'slow_down' })
    assert.deepEqual(parseDeviceTokenPoll(400, { error: 'access_denied' }), { status: 'denied' })
    assert.deepEqual(parseDeviceTokenPoll(400, { error: 'expired_token' }), { status: 'expired' })
  })

  it('refuses unknown error codes, inherited keys and non-object bodies', () => {
    assert.equal(parseDeviceTokenPoll(400, { error: 'invalid_grant' }), null)
    assert.equal(parseDeviceTokenPoll(400, { error: 'toString' }), null)
    assert.equal(parseDeviceTokenPoll(400, { error: 'constructor' }), null)
    assert.equal(parseDeviceTokenPoll(500, null), null)
  })
})
