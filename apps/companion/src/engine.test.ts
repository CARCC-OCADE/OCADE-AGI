import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createOcadeGatewayEngine, type RunOcade } from './engine.ts'

function recordingRun(failOn: readonly string[] = []): { run: RunOcade; calls: string[] } {
  const calls: string[] = []
  const run: RunOcade = async (_python, args) => {
    const verb = args.join(' ')
    calls.push(verb)
    if (failOn.some((prefix) => verb.startsWith(prefix))) {
      throw new Error(`ocade ${verb} failed`)
    }
  }
  return { run, calls }
}

describe('ocade gateway engine ownership', () => {
  it('stops a gateway it started', async () => {
    const { run, calls } = recordingRun(['gateway attach'])
    const engine = createOcadeGatewayEngine('python3', run)
    await engine.start()
    await engine.stop()
    assert.deepEqual(calls, ['gateway attach --json', 'gateway ensure --json', 'gateway stop'])
  })

  it('leaves a gateway it attached to running on Stop', async () => {
    const { run, calls } = recordingRun()
    const engine = createOcadeGatewayEngine('python3', run)
    await engine.start()
    await engine.stop()
    assert.deepEqual(calls, ['gateway attach --json', 'gateway ensure --json'])
  })

  it('does not stop anything when ensure fails before a gateway is started', async () => {
    const { run, calls } = recordingRun(['gateway ensure'])
    const engine = createOcadeGatewayEngine('python3', run)
    await assert.rejects(engine.start())
    await engine.stop()
    assert.ok(!calls.includes('gateway stop'))
  })

  it('stops at most once', async () => {
    const { run, calls } = recordingRun(['gateway attach'])
    const engine = createOcadeGatewayEngine('python3', run)
    await engine.start()
    await engine.stop()
    await engine.stop()
    assert.equal(calls.filter((call) => call === 'gateway stop').length, 1)
  })
})
