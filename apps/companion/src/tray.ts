/**
 * Tray menu model. Pure: `buildTrayMenu(status)` decides what the menu shows and
 * which entries are enabled. A tray adapter (Electron Tray, or the headless
 * stdout adapter in main.ts) only renders the result and reports the chosen action.
 */

import type { Companion, CommandResult } from './companion.ts'
import type { CompanionStatus } from './status.ts'

export type TrayAction = 'start' | 'pair' | 'pause' | 'resume' | 'disconnect' | 'stop'

export interface TrayItem {
  /** A TrayAction for clickable entries, or 'header' / 'pairing-code' for informational lines. */
  readonly id: TrayAction | 'header' | 'pairing-code'
  readonly label: string
  readonly enabled: boolean
}

export interface TrayMenu {
  readonly items: readonly TrayItem[]
}

interface ActionRule {
  readonly action: TrayAction
  readonly label: string
  readonly enabled: (status: CompanionStatus) => boolean
}

const isPairingOpen = (status: CompanionStatus): boolean =>
  status.pairing.kind === 'unpaired' || status.pairing.kind === 'failed'

// Enablement mirrors the controller's rules. A rule enabled here must be a legal command there.
const ACTION_RULES: readonly ActionRule[] = [
  { action: 'start', label: 'Start', enabled: (s) => s.lifecycle === 'stopped' },
  {
    action: 'pair',
    label: 'Pair this computer',
    enabled: (s) => (s.lifecycle === 'running' || s.lifecycle === 'paused') && isPairingOpen(s),
  },
  { action: 'pause', label: 'Pause', enabled: (s) => s.lifecycle === 'running' },
  { action: 'resume', label: 'Resume', enabled: (s) => s.lifecycle === 'paused' },
  {
    action: 'disconnect',
    label: 'Disconnect',
    enabled: (s) => s.pairing.kind === 'paired' || s.pairing.kind === 'awaiting_approval',
  },
  { action: 'stop', label: 'Stop', enabled: (s) => s.lifecycle === 'running' || s.lifecycle === 'paused' },
]

const headerLabel = (status: CompanionStatus): string => {
  const pairing = status.pairing.kind === 'paired' ? 'paired' : 'not paired'
  return `Ocade Companion: ${status.lifecycle}, ${pairing}`
}

export function buildTrayMenu(status: CompanionStatus): TrayMenu {
  const items: TrayItem[] = [{ id: 'header', label: headerLabel(status), enabled: false }]
  if (status.pairing.kind === 'awaiting_approval') {
    const { userCode, verificationUri } = status.pairing
    items.push({
      id: 'pairing-code',
      label: `Enter code ${userCode} at ${verificationUri}`,
      enabled: false,
    })
  }
  for (const rule of ACTION_RULES) {
    items.push({ id: rule.action, label: rule.label, enabled: rule.enabled(status) })
  }
  return { items }
}

const ACTION_COMMANDS: Record<TrayAction, (companion: Companion) => Promise<CommandResult>> = {
  start: (companion) => companion.start(),
  pair: (companion) => companion.pair(),
  pause: (companion) => companion.pause(),
  resume: (companion) => companion.resume(),
  disconnect: (companion) => companion.disconnect(),
  stop: (companion) => companion.stop(),
}

/** Runs a menu action. The companion's own legality check decides; a disabled item is a no-op there too. */
export function runTrayAction(companion: Companion, action: TrayAction): Promise<CommandResult> {
  return ACTION_COMMANDS[action](companion)
}
