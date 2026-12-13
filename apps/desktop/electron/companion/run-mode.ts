import fs from 'node:fs'

export type RunMode = 'per-task' | 'always-on'

export const DEFAULT_RUN_MODE: RunMode = 'always-on'

/** Unreadable or unrecognised values fall back to the default; a preference file never blocks startup. */
export function readRunMode(file: string): RunMode {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(file, 'utf8')).mode

    return value === 'per-task' || value === 'always-on' ? value : DEFAULT_RUN_MODE
  } catch {
    return DEFAULT_RUN_MODE
  }
}

export function writeRunMode(file: string, mode: RunMode): void {
  const temporary = `${file}.tmp`
  fs.writeFileSync(temporary, JSON.stringify({ mode }), { mode: 0o600 })
  fs.renameSync(temporary, file)
}

/** Per-task Companions leave the tray when a task they were showing finishes; always-on never does. */
export function shouldQuitAfterTask(mode: RunMode, wasBusy: boolean, busy: boolean): boolean {
  return mode === 'per-task' && wasBusy && !busy
}
