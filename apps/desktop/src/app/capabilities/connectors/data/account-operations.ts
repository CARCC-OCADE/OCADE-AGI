import type {
  ConnectionOperationStatus,
  ConnectionSettleReason,
  ConnectionUpdatePayload,
  ConnectorsConnectResult
} from '@ocade/shared'
import { atom } from 'nanostores'

import type { ProfileScope } from '@/ocade'
import { type ConnectionTarget, parseConnectionTarget } from '@/store/connection-request'
import { activeGatewayConnectionId } from '@/store/gateway'
import { normalizeProfileKey } from '@/store/profile'

import type { HostedConnectorInput } from '../types'

import { invalidateConnectorsList } from './keys'
import { accountOperationStatus } from './rpc'

export interface AccountOperation {
  connectors: string[]
  deadlineAt: number
  opId: string
  /** Whether the start repaired an existing connection; a retry sends the same request. */
  reconnect: boolean
  /** Where the browser's return shows the user; absent means the app's Connectors page. */
  returnRoute?: string
  scope: ProfileScope
  seq: number
  settled: boolean
  settledBy: ConnectionSettleReason | null
  targets: ConnectionTarget[]
}

export const $accountOperations = atom<Readonly<Record<string, AccountOperation>>>({})

const parseTargets = (targets: ConnectionUpdatePayload['targets']): ConnectionTarget[] =>
  targets.map(parseConnectionTarget).filter((target): target is ConnectionTarget => target !== null)

// A bare profile name rides the active connection, so `'home'` and `{connectionId: <active>, profile: 'home'}` are
// the same backend and must match.
function resolvedScopeKey(scope: ProfileScope): string {
  const active = activeGatewayConnectionId() ?? 'local'

  if (scope instanceof Object) {
    return `${(scope.connectionId ?? '').trim() || 'local'}::${normalizeProfileKey(scope.profile)}`
  }

  return `${active}::${normalizeProfileKey(scope)}`
}

/** The open (else newest) operation for one app in one profile scope; other profiles' sign-ins are not this one's. */
export function accountOperationFor(
  operations: Readonly<Record<string, AccountOperation>>,
  slug: string,
  scope: ProfileScope
): AccountOperation | null {
  const key = resolvedScopeKey(scope)

  const mine = Object.values(operations).filter(
    operation => operation.connectors.includes(slug) && resolvedScopeKey(operation.scope) === key
  )

  return mine.find(operation => !operation.settled) ?? mine[mine.length - 1] ?? null
}

/** Marks the apps whose sign-in this window still has open, which the gateway's list cannot know. */
export const withOpenSignIns = (
  rows: readonly HostedConnectorInput[],
  operations: Readonly<Record<string, AccountOperation>>,
  scope: ProfileScope
): HostedConnectorInput[] =>
  rows.map(row => ({ ...row, signingIn: accountOperationFor(operations, row.slug, scope)?.settled === false }))

const RETRYABLE: readonly ConnectionTarget['state'][] = ['failed', 'expired']

/**
 * An open operation whose every target failed or expired: nothing waits on a browser, and the backend keeps it
 * open so the same request can mint a fresh link.
 */
export const retryable = (operation: AccountOperation | null): operation is AccountOperation =>
  operation !== null &&
  !operation.settled &&
  operation.targets.length > 0 &&
  operation.targets.every(target => RETRYABLE.includes(target.state))

export function startAccountOperation(
  scope: ProfileScope,
  connectors: readonly string[],
  snapshot: ConnectorsConnectResult,
  reconnect = false,
  returnRoute?: string
): AccountOperation {
  const operation: AccountOperation = {
    connectors: [...connectors],
    deadlineAt: snapshot.deadline_at,
    opId: snapshot.op_id,
    reconnect,
    returnRoute,
    scope,
    seq: snapshot.seq,
    settled: snapshot.settled,
    settledBy: snapshot.settled_by ?? null,
    targets: parseTargets(snapshot.targets)
  }

  const kept = Object.entries($accountOperations.get()).filter(
    ([, previous]) => !previous.settled || !previous.connectors.some(slug => operation.connectors.includes(slug))
  )

  $accountOperations.set({ ...Object.fromEntries(kept), [operation.opId]: operation })
  refetchOnSettle(operation)

  return operation
}

function carryLink(held: ConnectionTarget | undefined, target: ConnectionTarget): ConnectionTarget {
  if (!held) {
    return target
  }

  const reissued = target.state === 'initiated' && held.state !== 'initiated'

  return {
    ...target,
    connectUrl: target.connectUrl ?? (reissued ? null : held.connectUrl),
    connectionId: target.connectionId || held.connectionId
  }
}

type SnapshotSource = 'broadcast' | 'reply'

function applySnapshot(
  opId: string,
  snapshot: Pick<ConnectionOperationStatus, 'deadline_at' | 'seq' | 'settled' | 'settled_by' | 'targets'>,
  source: SnapshotSource
): void {
  const current = $accountOperations.get()[opId]

  if (!current || (source === 'broadcast' ? snapshot.seq <= current.seq : snapshot.seq < current.seq)) {
    return
  }

  const held = new Map(current.targets.map(target => [target.name, target] as const))

  const next: AccountOperation = {
    ...current,
    deadlineAt: snapshot.deadline_at,
    seq: snapshot.seq,
    settled: snapshot.settled,
    settledBy: snapshot.settled_by ?? null,
    targets: parseTargets(snapshot.targets).map(target => carryLink(held.get(target.name), target))
  }

  $accountOperations.set({ ...$accountOperations.get(), [next.opId]: next })
  refetchOnSettle(next)
}

export function applyAccountConnectionUpdate(payload: ConnectionUpdatePayload): void {
  if (payload.owner.type !== 'account') {
    return
  }

  applySnapshot(payload.op_id, payload, 'broadcast')
}

export async function syncAccountOperation(opId: string): Promise<void> {
  const operation = $accountOperations.get()[opId]

  if (!operation) {
    return
  }

  try {
    const status = await accountOperationStatus(operation.scope, opId)
    applySnapshot(opId, status, 'reply')
    // eslint-disable-next-line no-empty
  } catch {}
}

export function clearAccountOperation(opId: string): void {
  const operations = $accountOperations.get()

  if (!(opId in operations)) {
    return
  }

  const next = { ...operations }
  delete next[opId]
  $accountOperations.set(next)
}

function refetchOnSettle(operation: AccountOperation): void {
  if (operation.settled) {
    invalidateConnectorsList(operation.scope)
  }
}
