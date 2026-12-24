import { useStore } from '@nanostores/react'

import type { ProfileScope } from '@/ocade'

import { ConnectElement } from './connect-element'
import { ConnectorDialog } from './connector-dialog'
import {
  $accountOperations,
  type AccountOperation,
  accountOperationFor,
  clearAccountOperation,
  retryable
} from './data/account-operations'
import type { ConnectorCardModel } from './types'

export interface HostedConnectorDialogProps {
  card: ConnectorCardModel
  /** A start for this app is in flight. */
  connecting: boolean
  onClose: () => void
  onGiveUp: (opId: string) => void
  /** Sends a failed operation's own request again, so the backend mints a fresh link on that operation. */
  onRetry: (operation: AccountOperation) => void
  onVerb: () => void
  profile: ProfileScope
}

export function HostedConnectorDialog({
  card,
  connecting,
  onClose,
  onGiveUp,
  onRetry,
  onVerb,
  profile
}: HostedConnectorDialogProps) {
  const operation = accountOperationFor(useStore($accountOperations), card.slug, profile)

  const element = unfinished(operation) ? (
    <ConnectElement
      onRetry={retryable(operation) ? () => onRetry(operation) : undefined}
      onStopWaiting={() => onGiveUp(operation.opId)}
      operation={operation}
      retrying={connecting}
    />
  ) : undefined

  return (
    <ConnectorDialog
      card={card}
      connectElement={element}
      onOpenChange={next => {
        if (!next) {
          if (operation?.settled) {
            clearAccountOperation(operation.opId)
          }

          onClose()
        }
      }}
      onVerb={onVerb}
      open
    />
  )
}

function unfinished(operation: AccountOperation | null): operation is AccountOperation {
  return operation !== null && (!operation.settled || !operation.targets.every(target => target.state === 'connected'))
}
