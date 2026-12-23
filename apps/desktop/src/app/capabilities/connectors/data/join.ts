import type { ConnectorRow, McpRuntimeStatus, McpServerRuntimeRow, McpServerSummary } from '@ocade/shared'

import { connectorTitle } from '@/lib/connector-tools'
import { type McpServers, serverEnabled } from '@/lib/mcp-servers'
import { readToolsFilter } from '@/lib/mcp-tool-filter'

import { canAuthenticate, canReauthenticate } from '../../mcp/mcp-status'
import type { HostedConnectorInput, LocalServerInput, LocalServerStatus } from '../types'

const text = (value: null | string | undefined): string | undefined =>
  value !== null && value !== undefined && value.trim() !== '' ? value : undefined

export const hostedRows = (list: readonly ConnectorRow[]): HostedConnectorInput[] =>
  list
    .filter(row => row.connector !== '')
    .map(row => ({
      connected: row.connected,
      connectionStatus: row.connection_status ?? undefined,
      enabled: row.enabled,
      slug: row.connector,
      statusReason: text(row.status_reason),
      toolsOff: row.gateway_disabled_tools?.length || undefined
    }))

export interface LocalJoinInput {
  servers: McpServers
  status: Readonly<Record<string, LocalServerStatus>>
  toolCounts?: Readonly<Record<string, { on: number; total: number }>>
  usage?: Readonly<Record<string, number>>
}

interface ServerEntry {
  args?: string[]
  command?: string
  url?: string
}

const targetOf = (entry: McpServers[string]): string => {
  // SAFETY: mcp.json is hand-written, so each field is read back as absent unless it is the string it claims.
  const { args, command, url } = entry as ServerEntry

  if (text(url) !== undefined) {
    return url ?? ''
  }

  const parts = Array.isArray(args) ? args : []

  return [text(command) ?? '', ...parts].join(' ').trim()
}

export function joinLocalServers({ servers, status, toolCounts, usage }: LocalJoinInput): LocalServerInput[] {
  return Object.entries(servers).map(([name, entry]) => {
    const counts = toolCounts?.[name]
    const calls = usage?.[name]
    const raw = status[name] ?? 'unknown'

    return {
      authType: entry.auth === 'oauth' ? 'oauth' : entry.headers instanceof Object ? 'apiKey' : 'none',
      canAuthenticate: canAuthenticate(entry, raw) || canReauthenticate(entry),
      enabled: serverEnabled(entry),
      name,
      status: raw,
      target: targetOf(entry),
      toolsOn: counts?.on,
      toolsTotal: counts?.total,
      unused: calls === undefined ? undefined : calls === 0
    }
  })
}

const RUNTIME_STATUS = {
  configured: 'unknown',
  connected: 'ok',
  connecting: 'probing',
  disabled: 'off',
  failed: 'error',
  lazy: 'unknown'
} satisfies Record<McpRuntimeStatus, LocalServerStatus>

export interface PluginServerJoinInput {
  runtime: readonly McpServerRuntimeRow[]
  servers: readonly McpServerSummary[]
}

export function pluginServerRows({ runtime, servers }: PluginServerJoinInput): LocalServerInput[] {
  const live = new Map(runtime.map(row => [row.name, row]))

  return servers
    .filter(row => row.source === 'plugin')
    .map(row => {
      const state = live.get(row.name)
      const split = row.name.indexOf('__')
      const remoteHttp = row.transport === 'http' && text(row.url) !== undefined
      const oauthCapable = remoteHttp && (row.auth === 'oauth' || !row.auth)

      const status: LocalServerStatus = state?.needs_auth
        ? 'needs-auth'
        : state
          ? RUNTIME_STATUS[state.status]
          : 'unknown'

      const toolsFilter = row.tools !== null && row.tools !== undefined ? readToolsFilter({ tools: row.tools }) : undefined

      return {
        authType: row.auth === 'oauth' ? 'oauth' : row.auth === 'header' ? 'apiKey' : 'none',
        canAuthenticate: oauthCapable,
        description: text(row.description),
        enabled: row.enabled,
        name: row.name,
        plugin: row.plugin ?? '',
        status,
        target: text(row.url) ?? [row.command ?? '', ...row.args].join(' ').trim(),
        title: connectorTitle(split === -1 ? row.name : row.name.slice(split + 2)),
        toolsFilter: toolsFilter && (toolsFilter.include !== undefined || toolsFilter.exclude !== undefined)
          ? toolsFilter
          : undefined,
        toolsTotal: state?.tools
      }
    })
}
