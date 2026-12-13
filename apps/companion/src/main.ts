/**
 * Headless entry point. Runs the companion without Electron so the lifecycle
 * can be exercised from a terminal. It stands in for the tray menu.
 *
 *   node apps/companion/src/main.ts [python] [--demo]
 *
 * --demo wires in-memory pairing, channel and engine adapters so the pairing
 * flow can be walked through end to end. Without it, pairing reports a transport
 * failure because the website pairing endpoints are not wired yet.
 *
 * Commands, one per stdin line: start, pair, pause, resume, disconnect, stop.
 * `stop` (or Ctrl-C) stops the engine, closes the channel and exits.
 */

import { createInterface } from 'node:readline'

import { type Companion, createCompanion } from './companion.ts'
import { createFakeChannel, createFakeEngine, createFakePairingApi, createMemoryCredentialStore, FAKE_APPROVAL } from './fakes.ts'
import { createOcadeGatewayEngine } from './engine.ts'
import { buildTrayMenu, runTrayAction, type TrayAction } from './tray.ts'
import type { Clock, PairingApi, TrayPort } from './ports.ts'

const TRAY_ACTIONS: readonly TrayAction[] = ['start', 'pair', 'pause', 'resume', 'disconnect', 'stop']

const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

const unwiredPairingApi: PairingApi = {
  async requestDeviceCode() {
    throw new Error('pairing endpoint not configured')
  },
  async pollDeviceToken() {
    throw new Error('pairing endpoint not configured')
  },
  async revokeDevice() {
    return undefined
  },
}

function stdoutTray(): TrayPort {
  return {
    render(menu) {
      const lines = menu.items.map((item) => `  [${item.enabled ? 'x' : ' '}] ${item.id}: ${item.label}`)
      console.log(lines.join('\n'))
    },
    dispose() {
      console.log('tray removed')
    },
  }
}

function wire(args: readonly string[]): Companion {
  if (args.includes('--demo')) {
    const pairing = createFakePairingApi({ polls: [{ status: 'pending' }, FAKE_APPROVAL], intervalMs: 1_000 })
    return createCompanion({
      clock: realClock,
      pairingApi: pairing.api,
      credentials: createMemoryCredentialStore(),
      engine: createFakeEngine(),
      channel: createFakeChannel(),
    })
  }
  const python = args.find((arg) => !arg.startsWith('--')) ?? 'python3'
  return createCompanion({
    clock: realClock,
    pairingApi: unwiredPairingApi,
    credentials: createMemoryCredentialStore(),
    engine: createOcadeGatewayEngine(python),
    channel: { connect: async () => undefined, disconnect: async () => undefined },
  })
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const companion = wire(args)
  const tray = stdoutTray()
  companion.subscribe((status) => {
    console.log(JSON.stringify(status))
    tray.render(buildTrayMenu(status))
  })

  const shutdown = async (): Promise<void> => {
    await companion.stop()
    tray.dispose()
    process.exit(0)
  }
  process.on('SIGINT', () => void shutdown())

  const input = createInterface({ input: process.stdin })
  input.on('line', (line) => {
    const word = line.trim()
    if (word === 'stop') {
      void shutdown()
      return
    }
    if (!(TRAY_ACTIONS as readonly string[]).includes(word)) {
      console.log(`unknown command: ${word}`)
      return
    }
    void runTrayAction(companion, word as TrayAction)
  })

  await runTrayAction(companion, 'start')
}

void main()
