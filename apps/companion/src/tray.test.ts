import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { buildTrayMenu, type TrayAction } from './tray.ts'
import { STATUS_SCHEMA_VERSION, type CompanionStatus, type LifecycleState } from './status.ts'
import type { PairingState } from './pairing.ts'

function status(lifecycle: LifecycleState, pairing: PairingState = { kind: 'unpaired' }): CompanionStatus {
  return {
    schemaVersion: STATUS_SCHEMA_VERSION,
    lifecycle,
    acceptingWork: lifecycle === 'running',
    pairing,
    channel: 'offline',
    engine: { state: 'up', error: null },
    updatedAt: 0,
  }
}

function enabledActions(menu: ReturnType<typeof buildTrayMenu>): TrayAction[] {
  return menu.items.flatMap((item) => (item.enabled && item.id !== 'header' && item.id !== 'pairing-code' ? [item.id] : []))
}

describe('buildTrayMenu', () => {
  it('offers Start only when stopped', () => {
    assert.deepEqual(enabledActions(buildTrayMenu(status('stopped'))), ['start'])
  })

  it('offers Pair, Pause and Stop while running and unpaired', () => {
    assert.deepEqual(enabledActions(buildTrayMenu(status('running'))), ['pair', 'pause', 'stop'])
  })

  it('offers Resume and not Pause while paused', () => {
    assert.deepEqual(enabledActions(buildTrayMenu(status('paused', { kind: 'paired', deviceId: 'dev_1' }))), [
      'resume',
      'disconnect',
      'stop',
    ])
  })

  it('shows the user code and offers Disconnect while awaiting approval', () => {
    const menu = buildTrayMenu(
      status('running', {
        kind: 'awaiting_approval',
        userCode: 'ABCD-1234',
        verificationUri: 'https://example.invalid/pair',
        expiresAt: 1,
        intervalMs: 5_000,
      }),
    )
    assert.ok(menu.items.some((item) => item.id === 'pairing-code' && item.label.includes('ABCD-1234') && !item.enabled))
    assert.ok(enabledActions(menu).includes('disconnect'))
    assert.ok(!enabledActions(menu).includes('pair'))
  })

  it('never shows an enabled action the controller would refuse', () => {
    const menu = buildTrayMenu(status('stopped', { kind: 'paired', deviceId: 'dev_1' }))
    assert.ok(!enabledActions(menu).includes('pause'))
    assert.ok(!enabledActions(menu).includes('stop'))
  })
})
