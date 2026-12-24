import { useCallback, useState } from 'react'

import type { ProfileScope } from '@/ocade'

import { type AccountOperation, clearAccountOperation, startAccountOperation } from './account-operations'
import { invalidateConnectorsList } from './keys'
import { asConnectorError, connectAccountConnectors, type ConnectorRpcError, respondToAccountOperation } from './rpc'

export type WriteOutcome = { error: ConnectorRpcError; ok: false } | { ok: true }

export type ConnectOutcome = { error: ConnectorRpcError; ok: false } | { ok: true; operation: AccountOperation }

export interface ConnectOptions {
  /** Repairs the app's existing connection instead of opening a new one. */
  reconnect?: boolean
  /** Where the browser's return shows the user; the Connectors page when absent. */
  returnRoute?: string
}

export interface ConnectorConnect {
  connect: (slug: string, options?: ConnectOptions) => Promise<ConnectOutcome>
  giveUp: (opId: string) => Promise<WriteOutcome>
  pending: null | string
}

export function useConnectConnector(scope: ProfileScope): ConnectorConnect {
  const [pending, setPending] = useState<null | string>(null)

  const connect = useCallback(
    async (slug: string, options?: ConnectOptions): Promise<ConnectOutcome> => {
      setPending(slug)

      try {
        const reconnect = options?.reconnect ?? false
        const snapshot = await connectAccountConnectors(scope, [slug], reconnect)

        return { ok: true, operation: startAccountOperation(scope, [slug], snapshot, reconnect, options?.returnRoute) }
      } catch (error) {
        return { error: asConnectorError(error), ok: false }
      } finally {
        setPending(null)
      }
    },
    [scope]
  )

  const giveUp = useCallback(
    async (opId: string): Promise<WriteOutcome> => {
      clearAccountOperation(opId)

      try {
        await respondToAccountOperation(scope, opId, { settled_by: 'continue' })

        return { ok: true }
      } catch (error) {
        return { error: asConnectorError(error), ok: false }
      } finally {
        invalidateConnectorsList(scope)
      }
    },
    [scope]
  )

  return { connect, giveUp, pending }
}
