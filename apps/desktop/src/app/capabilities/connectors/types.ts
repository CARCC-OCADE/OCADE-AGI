import type { McpToolsFilter } from '@/lib/mcp-tool-filter'

export type ConnectorAuthType = 'apiKey' | 'none' | 'oauth'

export type ConnectorResidency = 'hosted' | 'local'

export type LocalServerStatus = 'error' | 'needs-auth' | 'off' | 'ok' | 'probing' | 'unknown'

export interface HostedConnectorInput {
  connected: boolean
  connectionStatus?: string
  enabled: boolean
  /** A sign-in this window started for the app is still open. */
  signingIn?: boolean
  slug: string
  statusReason?: string
  toolsOff?: number
}

export interface LocalServerInput {
  authType?: ConnectorAuthType
  canAuthenticate?: boolean
  enabled: boolean
  name: string
  plugin?: string
  status: LocalServerStatus
  target: string
  title?: string
  toolsFilter?: McpToolsFilter
  toolsOn?: number
  toolsTotal?: number
  unused?: boolean
}

export interface ToolInput {
  description: string
  facet: string
  name: string
  slug: string
}

export type ConnectorState = 'available' | 'broken' | 'connected' | 'connecting' | 'expired' | 'off' | 'unknown'

export type ConnectorStateWord =
  | 'accessExpired'
  | 'available'
  | 'connected'
  | 'connecting'
  | 'connectionUnknown'
  | 'couldNotConnect'
  | 'serverConnecting'
  | 'serverError'
  | 'serverNeedsAuth'
  | 'serverOff'
  | 'serverOn'
  | 'serverOnUnused'

export type ConnectorFactKey = 'tools' | 'toolsOff' | 'toolsOn' | 'toolsSomeOn'

export interface ConnectorFact {
  count: number
  key: ConnectorFactKey
  on?: number
}

export interface ConnectorReason {
  key: 'finishSignIn' | 'reconnect' | 'serverError' | 'serverNeedsAuth'
  text?: string
}

export type ConnectorVerb = 'authenticate' | 'connect' | 'openLogs' | 'reconnect' | 'stopWaiting' | 'tryAgain'

export interface ConnectorWayHosted {
  connected: boolean
  fact?: ConnectorFact
  reason?: ConnectorReason
  state: ConnectorState
  verb?: ConnectorVerb
}

export interface ConnectorWayLocal {
  authType?: ConnectorAuthType
  canAuthenticate?: boolean
  fact?: ConnectorFact
  plugin?: string
  reason?: ConnectorReason
  serverEnabled?: boolean
  serverName?: string
  state: ConnectorState
  target?: string
  toolsFilter?: McpToolsFilter
  unused?: boolean
  verb?: ConnectorVerb
}

export type ConnectorWays = { hosted: ConnectorWayHosted; local: null } | { hosted: null; local: ConnectorWayLocal }

export interface ConnectorCardModel {
  fact?: ConnectorFact
  name: string
  plugin?: string
  reason?: ConnectorReason
  residency: ConnectorResidency
  slug: string
  state: ConnectorState
  stateWord: ConnectorStateWord
  verb?: ConnectorVerb
  ways: ConnectorWays
}

export type ConnectorGroupId = 'available' | 'connected' | 'local' | 'off'

export interface ConnectorGroupModel {
  cards: ConnectorCardModel[]
  id: ConnectorGroupId
}

export type ConnectorSegmentId = 'all' | ConnectorGroupId

export interface ConnectorSegmentModel {
  count: number
  id: ConnectorSegmentId
}

export interface ConnectorsFilter {
  query: string
  segment: ConnectorSegmentId
}

export interface ConnectorPageModel {
  groups: ConnectorGroupModel[]
  hiddenMatches: number
  segment: ConnectorSegmentId
  segments: ConnectorSegmentModel[]
}

export type HostedPhase = 'failed' | 'loading' | 'ready' | 'unavailable'

export interface ToolRowModel extends ToolInput {
  on: boolean
}

export type ToolsEditorStatus = 'loading' | 'needsAuth' | 'off' | 'unavailable'

export type ToolsEditorPhase = 'ready' | 'saving' | ToolsEditorStatus

export type SwitchState = 'mixed' | 'off' | 'on'

export interface FacetSummaryRow {
  facet: string
  switchState: SwitchState
  total: number
}

export interface ToolsEditorCounts {
  backOn: number
  off: number
}
