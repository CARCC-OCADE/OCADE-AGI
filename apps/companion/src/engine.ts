/**
 * Engine adapter: runs the Python engine through the CLI the desktop app already
 * uses (`python -m ocade_cli.main gateway ...`). No new Python surface is added.
 *
 * Ownership: the companion stops only a gateway it started. `gateway ensure` attaches
 * to a gateway that is already serving and does not say whether it started one, so
 * the adapter probes first with `gateway attach` (no --start, which never starts a
 * gateway). A probe that succeeds means someone else owns the gateway, and Stop leaves it running.
 */

import { execFile } from 'node:child_process'

import type { EngineLauncher } from './ports.ts'

const ENGINE_TIMEOUT_MS = 90_000

/** Runs one `ocade` CLI invocation. Rejects on a non-zero exit. */
export type RunOcade = (python: string, args: readonly string[]) => Promise<void>

export const runOcade: RunOcade = (python, args) =>
  new Promise((resolve, reject) => {
    execFile(python, ['-m', 'ocade_cli.main', ...args], { timeout: ENGINE_TIMEOUT_MS }, (error) => {
      if (error) {
        reject(new Error(`ocade ${args.join(' ')} failed`))
        return
      }
      resolve()
    })
  })

const ATTACH_PROBE = ['gateway', 'attach', '--json']
const ENSURE = ['gateway', 'ensure', '--json']
const STOP = ['gateway', 'stop']

export function createOcadeGatewayEngine(python: string, run: RunOcade = runOcade): EngineLauncher {
  let ownsGateway = false

  return {
    async start() {
      const alreadyServing = await run(python, ATTACH_PROBE).then(
        () => true,
        () => false,
      )
      await run(python, ENSURE)
      ownsGateway = !alreadyServing
    },
    async stop() {
      if (!ownsGateway) {
        return
      }
      ownsGateway = false
      await run(python, STOP)
    },
  }
}
