import { connectorTitle } from '@/lib/connector-tools'

import type {
  ConnectorCardModel,
  ConnectorFact,
  ConnectorReason,
  ConnectorsFilter,
  ConnectorState,
  ConnectorStateWord,
  ConnectorVerb,
  ConnectorWayHosted,
  ConnectorWayLocal,
  ConnectorWays,
  HostedConnectorInput,
  HostedPhase,
  LocalServerInput,
  LocalServerStatus
} from './types'

export const EMPTY_CONNECTORS_FILTER: ConnectorsFilter = { query: '', segment: 'all' }

interface Phase {
  reason: ConnectorReason['key'] | undefined
  state: ConnectorState
  verb: ConnectorVerb | undefined
}

const HOSTED_PHASES = {
  active: { reason: undefined, state: 'connected', verb: undefined },
  expired: { reason: 'reconnect', state: 'expired', verb: 'reconnect' },
  failed: { reason: 'reconnect', state: 'broken', verb: 'tryAgain' },
  inactive: { reason: 'reconnect', state: 'expired', verb: 'reconnect' },
  revoked: { reason: 'reconnect', state: 'expired', verb: 'reconnect' }
} satisfies Record<string, Phase>

const AVAILABLE_PHASE: Phase = { reason: undefined, state: 'available', verb: 'connect' }

const OFF_PHASE: Phase = { reason: undefined, state: 'off', verb: undefined }

const SIGNING_IN_PHASE: Phase = { reason: 'finishSignIn', state: 'connecting', verb: 'stopWaiting' }

const UNKNOWN_HOSTED_PHASE: Phase = { reason: undefined, state: 'unknown', verb: undefined }

function hostedPhaseFor(row: HostedConnectorInput): Phase {
  if (!row.enabled) {
    return OFF_PHASE
  }

  if (row.signingIn) {
    return SIGNING_IN_PHASE
  }

  const status = row.connectionStatus

  // A sign-in left pending somewhere else can only be started again from here.
  if (status === undefined || status === 'pending' || status === 'active') {
    return row.connected ? HOSTED_PHASES.active : AVAILABLE_PHASE
  }

  if (!Object.hasOwn(HOSTED_PHASES, status)) {
    return row.connected ? UNKNOWN_HOSTED_PHASE : AVAILABLE_PHASE
  }

  // SAFETY: guarded by `Object.hasOwn` on the line above.
  return HOSTED_PHASES[status as keyof typeof HOSTED_PHASES]
}

const LOCAL_PHASES = {
  error: { reason: 'serverError', state: 'broken', verb: 'openLogs' },
  'needs-auth': { reason: 'serverNeedsAuth', state: 'broken', verb: 'authenticate' },
  off: { reason: undefined, state: 'off', verb: undefined },
  ok: { reason: undefined, state: 'connected', verb: undefined },
  probing: { reason: undefined, state: 'connecting', verb: undefined },
  unknown: { reason: undefined, state: 'connecting', verb: undefined }
} satisfies Record<LocalServerStatus, Phase>

const HOSTED_WORDS = {
  available: 'available',
  broken: 'couldNotConnect',
  connected: 'connected',
  connecting: 'connecting',
  expired: 'accessExpired',
  off: 'serverOff',
  unknown: 'connectionUnknown'
} satisfies Record<ConnectorState, ConnectorStateWord>

const LOCAL_WORDS = {
  available: 'available',
  broken: 'serverError',
  connected: 'serverOn',
  connecting: 'serverConnecting',
  expired: 'serverError',
  off: 'serverOff',
  unknown: 'serverConnecting'
} satisfies Record<ConnectorState, ConnectorStateWord>

export function hostedWay(row: HostedConnectorInput): ConnectorWayHosted {
  const phase = hostedPhaseFor(row)

  return {
    connected: row.connected,
    fact: phase.state === 'connected' && row.toolsOff ? { count: row.toolsOff, key: 'toolsOff' } : undefined,
    reason: phase.reason
      ? { key: phase.reason, text: phase.reason === 'reconnect' ? row.statusReason : undefined }
      : undefined,
    state: phase.state,
    verb: phase.verb
  }
}

function localFact(server: LocalServerInput, state: ConnectorState): ConnectorFact | undefined {
  if (state !== 'connected' || server.unused === true || server.toolsTotal === undefined) {
    return undefined
  }

  if (server.toolsOn === undefined) {
    return { count: server.toolsTotal, key: 'tools' }
  }

  return server.toolsOn < server.toolsTotal
    ? { count: server.toolsTotal, key: 'toolsSomeOn', on: server.toolsOn }
    : { count: server.toolsOn, key: 'toolsOn' }
}

export function localWay(server: LocalServerInput): ConnectorWayLocal {
  const status: LocalServerStatus = server.enabled ? server.status : 'off'
  const phase = LOCAL_PHASES[status]

  return {
    authType: server.authType,
    canAuthenticate: server.canAuthenticate,
    fact: localFact(server, phase.state),
    plugin: server.plugin,
    reason: phase.reason ? { key: phase.reason } : undefined,
    serverEnabled: server.enabled,
    serverName: server.name,
    state: phase.state,
    target: server.target,
    toolsFilter: server.toolsFilter,
    unused: server.unused,
    verb: phase.verb === 'authenticate' && server.canAuthenticate === false ? 'openLogs' : phase.verb
  }
}

export function localWord(way: ConnectorWayLocal): ConnectorStateWord {
  if (way.reason?.key === 'serverNeedsAuth') {
    return 'serverNeedsAuth'
  }

  return way.state === 'connected' && way.unused === true ? 'serverOnUnused' : LOCAL_WORDS[way.state]
}

interface CardInput {
  name: string
  slug: string
  ways: ConnectorWays
}

function cardOf({ name, slug, ways }: CardInput): ConnectorCardModel {
  const base = { name, slug, ways }

  if (ways.hosted) {
    const way = ways.hosted

    return {
      ...base,
      fact: way.fact,
      reason: way.reason,
      residency: 'hosted',
      state: way.state,
      stateWord: HOSTED_WORDS[way.state],
      verb: way.verb
    }
  }

  const way = ways.local

  return {
    ...base,
    fact: way.fact,
    plugin: way.plugin,
    reason: way.reason,
    residency: 'local',
    state: way.state,
    stateWord: localWord(way),
    verb: way.verb
  }
}

export function localServerName(card: ConnectorCardModel): string {
  return card.ways.local?.serverName ?? card.slug
}

export interface DeriveCardsInput {
  hosted: readonly HostedConnectorInput[]
  local: readonly LocalServerInput[]
}

export const hostedCardKey = (slug: string) => `hosted:${slug}`

export const localCardKey = (name: string) => `local:${name}`

export const cardKey = (card: ConnectorCardModel): string =>
  card.ways.hosted === null ? localCardKey(card.slug) : hostedCardKey(card.slug)

// A configured server is its own card, keyed by its config name, so a deep link can still address it.
export function deriveCards({ hosted, local }: DeriveCardsInput): ConnectorCardModel[] {
  const cards = new Map<string, ConnectorCardModel>()

  for (const row of hosted) {
    cards.set(
      hostedCardKey(row.slug),
      cardOf({
        name: connectorTitle(row.slug),
        slug: row.slug,
        ways: { hosted: hostedWay(row), local: null }
      })
    )
  }

  for (const server of local) {
    cards.set(
      localCardKey(server.name),
      cardOf({
        name: server.title ?? connectorTitle(server.name),
        slug: server.name,
        ways: { hosted: null, local: localWay(server) }
      })
    )
  }

  return [...cards.values()]
}

export interface HostedPhaseInput {
  available?: boolean
  errored: boolean
  pending: boolean
}

export function hostedPhase({ available, errored, pending }: HostedPhaseInput): HostedPhase {
  if (errored) {
    return 'failed'
  }

  if (pending) {
    return 'loading'
  }

  return available === false ? 'unavailable' : 'ready'
}
