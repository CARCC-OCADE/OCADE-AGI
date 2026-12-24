import { useStore } from '@nanostores/react'

import { useI18n } from '@/i18n'
import type { ProfileScope } from '@/ocade'
import { notifyError } from '@/store/notifications'

import type { ConnectorCardModel } from '../types'

import { $accountOperations, type AccountOperation, accountOperationFor } from './account-operations'
import { type ConnectOutcome, useConnectConnector } from './mutations'

export interface HostedActions {
  busySlug: null | string
  connect: (card: ConnectorCardModel, reconnect: boolean) => Promise<ConnectOutcome>
  giveUp: (opId: string) => void
  /** Runs a failed sign-in's own request again, so the backend mints a fresh link on that operation. */
  retry: (card: ConnectorCardModel, operation: AccountOperation) => void
  /** Runs a hosted card's verb; false when the verb is not a hosted one (a local server's). */
  runHostedVerb: (card: ConnectorCardModel) => boolean
  startConnect: (card: ConnectorCardModel, reconnect: boolean) => Promise<void>
}

export interface HostedActionOptions {
  /** Runs after a sign-in starts. */
  onStarted?: (card: ConnectorCardModel) => void
  /** Where the browser's return shows the user; the Connectors page when absent. */
  returnRoute?: string
}

/** The hosted connect, reconnect and give-up paths, shared by the Connectors page and the chat's directory card. */
export function useHostedActions(
  scope: ProfileScope,
  { onStarted, returnRoute }: HostedActionOptions = {}
): HostedActions {
  const { t } = useI18n()
  const operations = useStore($accountOperations)
  const connector = useConnectConnector(scope)

  const connect = async (card: ConnectorCardModel, reconnect: boolean) => {
    const outcome = await connector.connect(card.slug, { reconnect, returnRoute })

    if (outcome.ok) {
      const url = outcome.operation.targets.find(target => target.connectUrl)?.connectUrl

      if (url) {
        void window.ocadeDesktop?.openExternal?.(url)
      }
    }

    return outcome
  }

  const connectOrNotify = async (card: ConnectorCardModel, reconnect: boolean): Promise<boolean> => {
    const outcome = await connect(card, reconnect)

    if (!outcome.ok) {
      notifyError(outcome.error, t.connectors.connectErrorFor(card.name))
    }

    return outcome.ok
  }

  const startConnect = async (card: ConnectorCardModel, reconnect: boolean) => {
    if (await connectOrNotify(card, reconnect)) {
      onStarted?.(card)
    }
  }

  const giveUp = (opId: string) => {
    void connector.giveUp(opId).then(outcome => {
      if (!outcome.ok) {
        notifyError(outcome.error, t.connectorsPage.page.writeFailed)
      }
    })
  }

  const stopWaiting = (card: ConnectorCardModel) => {
    const open = accountOperationFor(operations, card.slug, scope)

    if (open) {
      giveUp(open.opId)
    }
  }

  const runHostedVerb = (card: ConnectorCardModel): boolean => {
    if (card.ways.hosted === null) {
      return false
    }

    switch (card.verb) {
      case 'connect':
        void startConnect(card, false)

        return true

      case 'reconnect':

      case 'tryAgain':
        void startConnect(card, true)

        return true

      case 'stopWaiting':
        stopWaiting(card)

        return true

      default:
        return false
    }
  }

  return {
    busySlug: connector.pending,
    connect,
    giveUp,
    retry: (card, operation) => void connectOrNotify(card, operation.reconnect),
    runHostedVerb,
    startConnect
  }
}
