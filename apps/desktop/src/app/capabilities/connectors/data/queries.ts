import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo } from 'react'

import { GATEWAY_NOT_CONNECTED_MESSAGE } from '@/api/client'
import { translateNow } from '@/i18n'
import { isMissingRpcMethod, isOutOfSyncRpcParams } from '@/lib/gateway-rpc'
import { queryClient } from '@/lib/query-client'
import type { ProfileScope } from '@/ocade'
import { notifyError } from '@/store/notifications'
import { $gatewayState } from '@/store/session'

import { hostedPhase } from '../derive'
import type { HostedConnectorInput, HostedPhase, LocalServerInput } from '../types'

import { hostedRows, pluginServerRows } from './join'
import {
  CONNECTOR_GC_TIME,
  CONNECTORS_LIST_STALE_TIME,
  connectorsListQueryKey,
  invalidateConnectorsList,
  PLUGIN_SERVERS_STALE_TIME,
  pluginServersQueryKey
} from './keys'
import { seedOptions } from './persist'
import { listConnectors, listMcpServers, mcpServerStatus } from './rpc'

const CONNECTING_RETRIES = 5

export interface HostedConnectorsView {
  phase: HostedPhase
  refetch: () => void
  rows: HostedConnectorInput[]
}

/** The hosted connector list read, shared by the Connectors page and every count of it, so a count
 *  never fetches what the page already has (and paints from the persisted seed when there is one). */
export function useConnectorsListQuery(scope: ProfileScope, enabled = true) {
  const listSeed = useMemo(() => seedOptions<Awaited<ReturnType<typeof listConnectors>>>(scope, 'list'), [scope])

  return useQuery({
    ...listSeed,
    enabled,
    gcTime: CONNECTOR_GC_TIME,
    queryFn: () => listConnectors(scope).catch(reportVersionSkew),
    queryKey: connectorsListQueryKey(scope),
    refetchOnWindowFocus: true,
    retry: (count, error) => count < CONNECTING_RETRIES && error.message === GATEWAY_NOT_CONNECTED_MESSAGE,
    retryDelay: attempt => Math.min(8000, 1000 * 2 ** attempt),
    staleTime: CONNECTORS_LIST_STALE_TIME
  })
}

export function useHostedConnectors(scope: ProfileScope): HostedConnectorsView {
  const list = useConnectorsListQuery(scope)
  const phase = hostedPhase({ available: list.data?.available, errored: list.error !== null, pending: list.isPending })

  const rows = useMemo(
    () => (phase === 'unavailable' ? [] : hostedRows(list.data?.connectors ?? [])),
    [list.data, phase]
  )

  const refetch = useCallback(() => invalidateConnectorsList(scope), [scope])

  return { phase, refetch, rows }
}

const NO_PLUGIN_SERVERS: LocalServerInput[] = []

export function usePluginServers(scope: ProfileScope, enabled = true): LocalServerInput[] {
  const plugins = useQuery({
    enabled,
    gcTime: CONNECTOR_GC_TIME,
    queryFn: async () => {
      const [list, runtime] = await Promise.all([listMcpServers(scope), mcpServerStatus(scope)])

      return pluginServerRows({ runtime: runtime.servers, servers: list.servers })
    },
    queryKey: pluginServersQueryKey(scope),
    retry: (count, error) =>
      count < 3 && error instanceof Error && error.message.includes(GATEWAY_NOT_CONNECTED_MESSAGE),
    retryDelay: 800,
    staleTime: PLUGIN_SERVERS_STALE_TIME
  })

  useEffect(() => {
    if (!enabled) {
      return
    }

    const queryKey = pluginServersQueryKey(scope)

    return $gatewayState.listen((next, prev) => {
      if (prev !== 'open' && next === 'open' && queryClient.getQueryState(queryKey)?.status === 'error') {
        void queryClient.invalidateQueries({ queryKey })
      }
    })
  }, [enabled, scope])

  return plugins.data ?? NO_PLUGIN_SERVERS
}

function reportVersionSkew(cause: unknown): never {
  if (isMissingRpcMethod(cause) || isOutOfSyncRpcParams(cause instanceof Error ? cause : String(cause))) {
    notifyError(cause, translateNow('connectorsPage.page.hostedFailedTitle'))
  }

  throw cause
}
