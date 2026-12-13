import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createCompanion, type Companion, type CompanionDeps } from './companion.ts'
import {
  createFakeChannel,
  createFakeClock,
  createFakeEngine,
  createFakePairingApi,
  createMemoryCredentialStore,
  FAKE_APPROVAL,
  FAKE_DEVICE_CODE,
  FAKE_TOKEN,
  type FakeClock,
} from './fakes.ts'
import type { PollResult } from './ports.ts'

interface Rig {
  readonly companion: Companion
  readonly clock: FakeClock
  readonly pairing: ReturnType<typeof createFakePairingApi>
  readonly credentials: ReturnType<typeof createMemoryCredentialStore>
  readonly engine: ReturnType<typeof createFakeEngine>
  readonly channel: ReturnType<typeof createFakeChannel>
}

function rig(options: { polls?: PollResult[]; requestFails?: boolean; startError?: string; stored?: boolean } = {}): Rig {
  const clock = createFakeClock(0)
  const pairing = createFakePairingApi({ polls: options.polls, requestFails: options.requestFails, intervalMs: 5_000, expiresInMs: 60_000 })
  const credentials = createMemoryCredentialStore(options.stored ? { deviceId: 'dev_fake_1', token: FAKE_TOKEN } : null)
  const engine = createFakeEngine({ startError: options.startError })
  const channel = createFakeChannel()
  const deps: CompanionDeps = { clock, pairingApi: pairing.api, credentials, engine, channel }
  return { companion: createCompanion(deps), clock, pairing, credentials, engine, channel }
}

describe('companion lifecycle', () => {
  it('starts the engine and reports running with work accepted', async () => {
    const { companion, engine } = rig()
    const result = await companion.start()
    assert.equal(result.accepted, true)
    assert.equal(result.status.lifecycle, 'running')
    assert.equal(result.status.acceptingWork, true)
    assert.equal(result.status.engine.state, 'up')
    assert.equal(engine.starts.count, 1)
  })

  it('refuses a second Start', async () => {
    const { companion } = rig()
    await companion.start()
    const again = await companion.start()
    assert.equal(again.accepted, false)
    assert.equal(again.status.lifecycle, 'running')
  })

  it('Pause keeps the engine and channel up but stops accepting work, and Resume undoes it', async () => {
    const { companion, engine, channel } = rig({ stored: true })
    await companion.start()
    assert.equal(channel.connectedTokens.length, 1)
    const paused = await companion.pause()
    assert.equal(paused.status.lifecycle, 'paused')
    assert.equal(paused.status.acceptingWork, false)
    assert.equal(paused.status.channel, 'online')
    assert.equal(engine.stops.count, 0)
    const resumed = await companion.resume()
    assert.equal(resumed.status.lifecycle, 'running')
    assert.equal(resumed.status.acceptingWork, true)
  })

  it('rejects Pause and Resume when they are illegal', async () => {
    const { companion } = rig()
    assert.equal((await companion.pause()).accepted, false)
    await companion.start()
    assert.equal((await companion.resume()).accepted, false)
  })

  it('Stop stops the engine, closes the channel and reports stopped', async () => {
    const { companion, engine, channel } = rig({ stored: true })
    await companion.start()
    const stopped = await companion.stop()
    assert.equal(stopped.accepted, true)
    assert.equal(stopped.status.lifecycle, 'stopped')
    assert.equal(stopped.status.channel, 'offline')
    assert.equal(stopped.status.engine.state, 'down')
    assert.equal(engine.stops.count, 1)
    assert.equal(channel.disconnects.count, 1)
  })

  it('rejects Stop when already stopped', async () => {
    const { companion } = rig()
    assert.equal((await companion.stop()).accepted, false)
  })

  it('keeps the pairing across Stop and restores it with a fresh channel on the next Start', async () => {
    const { companion, channel } = rig({ stored: true })
    await companion.start()
    await companion.stop()
    const restarted = await companion.start()
    assert.deepEqual(restarted.status.pairing, { kind: 'paired', deviceId: 'dev_fake_1' })
    assert.deepEqual(channel.connectedTokens, [FAKE_TOKEN, FAKE_TOKEN])
  })

  it('reports an engine failure in status and returns to stopped instead of rejecting', async () => {
    const { companion } = rig({ startError: 'python missing' })
    const result = await companion.start()
    assert.equal(result.accepted, true)
    assert.equal(result.status.lifecycle, 'stopped')
    assert.deepEqual(result.status.engine, { state: 'error', error: 'python missing' })
  })
})

describe('companion pairing', () => {
  it('pairs through the device code grant, stores the credential and connects the channel', async () => {
    const { companion, pairing, credentials, channel, clock } = rig({ polls: [{ status: 'pending' }, FAKE_APPROVAL] })
    await companion.start()
    const issued = await companion.pair()
    assert.equal(issued.accepted, true)
    assert.equal(issued.status.pairing.kind, 'awaiting_approval')
    assert.equal(pairing.requests.count, 1)

    await clock.advance(5_000)
    assert.equal(pairing.polledCodes.length, 1)
    await clock.advance(5_000)
    assert.equal(pairing.polledCodes.length, 2)

    const paired = companion.getStatus()
    assert.deepEqual(paired.pairing, { kind: 'paired', deviceId: 'dev_fake_1' })
    assert.deepEqual(credentials.value, { deviceId: 'dev_fake_1', token: FAKE_TOKEN })
    assert.deepEqual(channel.connectedTokens, [FAKE_TOKEN])
    assert.equal(clock.pendingTimers(), 0)
  })

  it('applies slow_down by growing the poll interval', async () => {
    const { companion, clock, pairing } = rig({ polls: [{ status: 'slow_down' }] })
    await companion.start()
    await companion.pair()
    await clock.advance(5_000)
    const status = companion.getStatus()
    assert.equal(status.pairing.kind === 'awaiting_approval' && status.pairing.intervalMs, 10_000)
    await clock.advance(5_000)
    assert.equal(pairing.polledCodes.length, 1, 'the next poll waits for the grown interval')
    await clock.advance(5_000)
    assert.equal(pairing.polledCodes.length, 2)
  })

  it('fails with denied when the user refuses, and stops polling', async () => {
    const { companion, clock, pairing } = rig({ polls: [{ status: 'denied' }] })
    await companion.start()
    await companion.pair()
    await clock.advance(5_000)
    assert.deepEqual(companion.getStatus().pairing, { kind: 'failed', reason: 'denied' })
    assert.equal(clock.pendingTimers(), 0)
    await clock.advance(60_000)
    assert.equal(pairing.polledCodes.length, 1)
  })

  it('expires by the injected clock without waiting for the server', async () => {
    const { companion, clock, pairing } = rig({ polls: [] })
    await companion.start()
    await companion.pair()
    await clock.advance(60_000)
    assert.deepEqual(companion.getStatus().pairing, { kind: 'failed', reason: 'expired' })
    assert.equal(clock.pendingTimers(), 0)
    assert.ok(pairing.polledCodes.length <= 12)
  })

  it('reports a transport failure when the grant request fails, and allows a retry', async () => {
    const { companion } = rig({ requestFails: true })
    await companion.start()
    const failed = await companion.pair()
    assert.deepEqual(failed.status.pairing, { kind: 'failed', reason: 'transport' })
    const retry = await companion.pair()
    assert.equal(retry.accepted, true)
  })

  it('refuses to pair unless running or paused', async () => {
    const { companion, pairing } = rig()
    const stopped = await companion.pair()
    assert.equal(stopped.accepted, false)
    assert.equal(pairing.requests.count, 0)
  })

  it('cancels a pending pairing on Stop and never polls again', async () => {
    const { companion, clock, pairing } = rig({ polls: [] })
    await companion.start()
    await companion.pair()
    const stopped = await companion.stop()
    assert.equal(stopped.status.pairing.kind, 'unpaired')
    const polls = pairing.polledCodes.length
    await clock.advance(120_000)
    assert.equal(pairing.polledCodes.length, polls)
    assert.equal(clock.pendingTimers(), 0)
  })

  it('does not poll the device code again after it has been approved', async () => {
    const { companion, clock, pairing } = rig({ polls: [FAKE_APPROVAL] })
    await companion.start()
    await companion.pair()
    await clock.advance(5_000)
    await clock.advance(60_000)
    assert.equal(pairing.polledCodes.length, 1)
    assert.equal(pairing.polledCodes[0], FAKE_DEVICE_CODE)
  })
})

describe('companion disconnect', () => {
  it('drops the channel, wipes the credential, revokes best-effort and returns to unpaired', async () => {
    const { companion, credentials, channel, pairing } = rig({ stored: true })
    await companion.start()
    const result = await companion.disconnect()
    assert.equal(result.accepted, true)
    assert.equal(result.status.pairing.kind, 'unpaired')
    assert.equal(result.status.channel, 'offline')
    assert.equal(credentials.value, null)
    assert.equal(channel.disconnects.count, 1)
    assert.deepEqual(pairing.revokedTokens, [FAKE_TOKEN])
    assert.equal(result.status.engine.state, 'up', 'the engine stays up')
  })

  it('still wipes locally and succeeds when server revocation fails', async () => {
    const clock = createFakeClock(0)
    const pairing = createFakePairingApi({ revokeFails: true })
    const credentials = createMemoryCredentialStore({ deviceId: 'dev_fake_1', token: FAKE_TOKEN })
    const companion = createCompanion({ clock, pairingApi: pairing.api, credentials, engine: createFakeEngine(), channel: createFakeChannel() })
    await companion.start()
    const result = await companion.disconnect()
    assert.equal(result.accepted, true)
    assert.equal(result.status.pairing.kind, 'unpaired')
    assert.equal(credentials.value, null)
  })

  it('ignores channel reports from a connection that has been disconnected', async () => {
    const { companion, channel, clock } = rig({ polls: [FAKE_APPROVAL] })
    await companion.start()
    await companion.pair()
    await clock.advance(5_000)
    assert.equal(companion.getStatus().channel, 'online')
    await companion.disconnect()
    channel.emit('retrying')
    assert.equal(companion.getStatus().channel, 'offline')
  })

  it('rejects Disconnect when there is nothing to disconnect', async () => {
    const { companion } = rig()
    await companion.start()
    assert.equal((await companion.disconnect()).accepted, false)
  })

  it('cancels a pending approval on Disconnect', async () => {
    const { companion, clock, pairing } = rig({ polls: [] })
    await companion.start()
    await companion.pair()
    const result = await companion.disconnect()
    assert.equal(result.status.pairing.kind, 'unpaired')
    await clock.advance(120_000)
    assert.equal(pairing.polledCodes.length, 0)
  })
})

describe('companion status model', () => {
  it('is a frozen, versioned snapshot that never carries a device token or device code', async () => {
    const { companion, clock } = rig({ polls: [FAKE_APPROVAL] })
    await companion.start()
    await companion.pair()
    await clock.advance(5_000)
    const status = companion.getStatus()
    assert.equal(status.schemaVersion, 1)
    assert.ok(Object.isFrozen(status))
    const serialised = JSON.stringify(status)
    assert.ok(!serialised.includes(FAKE_TOKEN))
    assert.ok(!serialised.includes(FAKE_DEVICE_CODE))
    assert.equal(JSON.parse(serialised).schemaVersion, 1)
  })

  it('notifies subscribers after each change and stops after unsubscribe', async () => {
    const { companion } = rig()
    const seen: string[] = []
    const unsubscribe = companion.subscribe((status) => seen.push(status.lifecycle))
    await companion.start()
    assert.equal(seen[0], 'starting')
    assert.equal(seen.at(-1), 'running')
    unsubscribe()
    const count = seen.length
    await companion.pause()
    assert.equal(seen.length, count)
  })

  it('answers illegal commands without changing the snapshot lifecycle', async () => {
    const { companion } = rig()
    const before = companion.getStatus()
    const result = await companion.resume()
    assert.equal(result.accepted, false)
    assert.equal(result.status.lifecycle, before.lifecycle)
  })
})
