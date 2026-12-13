/**
 * Engine adapter: runs the bundled Python engine through the CLI the desktop app
 * already uses (`python -m ocade_cli.main gateway ensure|stop`). No new Python
 * surface is added. `ensure` is idempotent and does not replace a running service.
 */

import { execFile } from 'node:child_process'

import type { EngineLauncher } from './ports.ts'

const ENGINE_TIMEOUT_MS = 90_000

function runOcade(python: string, args: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(python, ['-m', 'ocade_cli.main', ...args], { timeout: ENGINE_TIMEOUT_MS }, (error) => {
      if (error) {
        reject(new Error(`ocade ${args.join(' ')} failed`))
        return
      }
      resolve()
    })
  })
}

export function createOcadeGatewayEngine(python: string): EngineLauncher {
  return {
    start: () => runOcade(python, ['gateway', 'ensure', '--json']),
    stop: () => runOcade(python, ['gateway', 'stop']),
  }
}
