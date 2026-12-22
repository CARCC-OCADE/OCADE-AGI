/**
 * Back up an agent: `ocade backup` on its backend, polled until the archive is written.
 * `runBackup` is pure async over an injected `request`, so it is tested without Electron.
 */

import { ocadeApiAs } from '@/api/client'
import type { OcadeApiRequest } from '@/global'

/** Which gateway and profile a call acts on. */
export interface BackupEndpoint {
  /** A registry connection id; null is the window's own backend. */
  connectionId: null | string
  profile: string
}

export type BackupRequestFn = <T>(owner: BackupEndpoint, request: OcadeApiRequest) => Promise<T>

export interface ActionStatus {
  exit_code: null | number
  lines: string[]
  running: boolean
}

const POLL_MS = 1_000

export interface BackupTiming {
  sleep: (ms: number) => Promise<void>
}

const realTiming: BackupTiming = { sleep: ms => new Promise(resolve => setTimeout(resolve, ms)) }

export interface WaitOptions {
  signal?: AbortSignal
  timing?: BackupTiming
}

/** Poll an action until it stops and return its last status; a non-zero exit is an error carrying
 *  its last lines. */
export async function waitForAction(
  request: BackupRequestFn,
  owner: BackupEndpoint,
  name: string,
  onLine: (line: string) => void,
  { signal, timing = realTiming }: WaitOptions = {}
): Promise<ActionStatus> {
  for (;;) {
    await timing.sleep(POLL_MS)
    signal?.throwIfAborted()

    const status = await request<ActionStatus>(owner, {
      path: `/api/actions/${encodeURIComponent(name)}/status?lines=40`
    })

    const last = status.lines.at(-1)

    if (last) {
      onLine(last)
    }

    if (!status.running) {
      if (status.exit_code !== 0) {
        throw new Error(status.lines.slice(-3).join('\n') || `${name} failed.`)
      }

      return status
    }
  }
}

/** `ocade backup` on `owner`; resolves to the archive path on that backend. */
export async function runBackup(
  request: BackupRequestFn,
  owner: BackupEndpoint,
  onLine: (line: string) => void = () => undefined,
  { signal, timing = realTiming }: { signal?: AbortSignal; timing?: BackupTiming } = {}
): Promise<string> {
  const started = await request<{ archive?: string; name: string }>(owner, {
    body: {},
    method: 'POST',
    path: '/api/ops/backup'
  })

  if (!started.archive) {
    throw new Error('The backup did not say where it was written.')
  }

  await waitForAction(request, owner, started.name, onLine, { signal, timing })

  return started.archive
}

export interface BackupResult {
  /** Where the archive sits on the backend that wrote it. */
  archive: string
  /** True once the user saved a copy (a canceled save dialog leaves it on the backend only). */
  saved: boolean
}

/** `ocade backup` of the whole Ocade home on `owner`, then a save of the archive. */
export async function backup(owner: BackupEndpoint, onLine?: (line: string) => void): Promise<BackupResult> {
  const archive = await runBackup((target, request) => ocadeApiAs(target, request), owner, onLine)
  const save = window.ocadeDesktop?.saveGatewayFile

  if (!save) {
    return { archive, saved: false }
  }

  // The backup route serves the archive from the host that wrote it; /api/fs/download would read
  // the profile's SSH workspace instead.
  const result = await save({
    ...owner,
    downloadPath: `/api/ops/backup/download?archive=${encodeURIComponent(archive)}`,
    path: archive,
    suggestedName: archive.split(/[\\/]/).pop()
  })

  return { archive, saved: result.saved }
}
