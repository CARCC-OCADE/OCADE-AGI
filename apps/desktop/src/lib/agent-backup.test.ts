import { describe, expect, it } from 'vitest'

import type { OcadeApiRequest } from '@/global'

import { type BackupEndpoint, type BackupRequestFn, runBackup } from './agent-backup'

const OWNER: BackupEndpoint = { connectionId: null, profile: 'coder' }
const instant = { sleep: async () => undefined }

describe('runBackup', () => {
  it('rejects a backup response without a path before polling', async () => {
    const calls: string[] = []

    const request: BackupRequestFn = async <T>(_owner: BackupEndpoint, req: OcadeApiRequest) => {
      calls.push(req.path)

      return { name: 'backup' } as T
    }

    await expect(runBackup(request, OWNER, undefined, { timing: instant })).rejects.toThrow(
      'The backup did not say where it was written.'
    )
    expect(calls).toEqual(['/api/ops/backup'])
  })
  it('polls until the action stops, then answers with the archive path', async () => {
    const statuses = [
      { exit_code: null, lines: ['working'], running: true },
      { exit_code: 0, lines: ['done'], running: false }
    ]

    const lines: string[] = []

    const request: BackupRequestFn = async <T>(_owner: BackupEndpoint, req: OcadeApiRequest) =>
      (req.method === 'POST' ? { archive: '/tmp/a.zip', name: 'backup' } : statuses.shift()) as T

    await expect(runBackup(request, OWNER, line => lines.push(line), { timing: instant })).resolves.toBe('/tmp/a.zip')
    expect(lines).toEqual(['working', 'done'])
  })
})
