import './connections.css'

import { useStore } from '@nanostores/react'
import { useState } from 'react'

import { Sheet, SheetContent } from '@/components/ui/sheet'
import { useRootAttribute } from '@/lib/root-attribute'
import type { ProfileScope } from '@/ocade'
import { readableError } from '@/store/notifications'

import type { McpServersController } from '../../mcp/use-mcp-servers'
import { $accountOperations, accountOperationFor } from '../data/account-operations'
import type { WriteOutcome } from '../data/mutations'
import { localServerName } from '../derive'
import type { ConnectorCardModel, ConnectorWayLocal } from '../types'

import {
  AvailabilityCard,
  canReauthenticateLocal,
  HeaderMenu,
  HostedConnectionCard,
  LocalServerCard,
  SheetBanner,
  type SheetBannerState,
  SheetHeader,
  ToolPermissionsCard,
  useLocalTools
} from './connection-sheet-parts'
import { useConnectionsCopy } from './connections-copy'

export interface ConnectionSheetProps {
  agentControls: boolean
  card: ConnectorCardModel
  controller: McpServersController
  onClose: () => void
  onConnect: (reconnect: boolean) => Promise<WriteOutcome>
  onGiveUp: (opId: string) => void
  onOpenPlugins?: (plugin: string) => void
  onOpenToolsPage: (card: ConnectorCardModel) => void
  onRemoveLocalServer: () => void
  profile: ProfileScope
}

export function ConnectionSheet({
  agentControls,
  card,
  controller,
  onClose,
  onConnect,
  onGiveUp,
  onOpenPlugins,
  onOpenToolsPage,
  onRemoveLocalServer,
  profile
}: ConnectionSheetProps) {
  const copy = useConnectionsCopy()
  // The drawer owns the window while it is open: its scrim covers the whole window and the band's
  // fixed chrome stands down, exactly as it does under a shell sheet (portal-shell.css,
  // data-portal-sheet). The drawer's own header keeps the top-right corner — close, and its menu
  // for a local server — so no app-level tool (the Layout editor) reads as the drawer's own actions.
  useRootAttribute('data-connection-sheet', true)
  const operation = accountOperationFor(useStore($accountOperations), card.slug, profile)
  const { hosted, local } = card.ways
  const serverName = localServerName(card)
  const plugin = card.plugin

  const [banner, setBanner] = useState<SheetBannerState | null>(null)
  const [busy, setBusy] = useState(false)

  const connect = async (reconnect: boolean) => {
    if (busy) {
      return
    }

    setBanner(null)
    setBusy(true)

    try {
      const outcome = await onConnect(reconnect)

      if (!outcome.ok) {
        setBanner({
          retry: () => void connect(reconnect),
          text: readableError(outcome.error, copy.errors.connectBody).message
        })
      }
    } finally {
      setBusy(false)
    }
  }

  const menu = local ? (
    <HeaderMenu
      onOpenPlugins={plugin && onOpenPlugins ? () => onOpenPlugins(plugin) : undefined}
      onReconnect={
        canReauthenticateLocal(controller.servers[serverName], local)
          ? () => void controller.authenticate(serverName)
          : undefined
      }
      onRefreshTools={() => void controller.runProbe(serverName, { refresh: true })}
      onRemove={plugin === undefined ? onRemoveLocalServer : undefined}
    />
  ) : null

  return (
    <Sheet
      onOpenChange={next => {
        if (!next) {
          onClose()
        }
      }}
      open
    >
      <SheetContent
        aria-describedby={undefined}
        aria-label={card.name}
        className="conn-sheet gap-0 p-0 outline-none sm:max-w-none"
        data-page-surface=""
        data-slot="connection-sheet"
        showCloseButton={false}
        side="right"
      >
        <SheetHeader card={card} connected={hosted?.connected ?? true} menu={menu} onClose={onClose} />

        <div className="conn-sheet-body min-h-0 flex-1 overflow-y-auto px-6 pb-6">
          {banner ? <SheetBanner banner={banner} busy={busy} onDismiss={() => setBanner(null)} /> : null}

          <div className="grid gap-3">
            {hosted ? (
              <HostedConnectionCard
                busy={busy}
                card={card}
                hosted={hosted}
                onConnect={reconnect => void connect(reconnect)}
                onGiveUp={onGiveUp}
                operation={operation}
              />
            ) : null}

            {local ? (
              <LocalServerSections
                agentControls={agentControls}
                card={card}
                controller={controller}
                local={local}
                onError={message => setBanner({ text: message })}
                onOpenPlugins={onOpenPlugins}
                onOpenTools={() => onOpenToolsPage(card)}
              />
            ) : null}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}

interface LocalServerSectionsProps {
  agentControls: boolean
  card: ConnectorCardModel
  controller: McpServersController
  local: ConnectorWayLocal
  onError: (message: string) => void
  onOpenPlugins?: (plugin: string) => void
  onOpenTools: () => void
}

function LocalServerSections({
  agentControls,
  card,
  controller,
  local,
  onError,
  onOpenPlugins,
  onOpenTools
}: LocalServerSectionsProps) {
  const name = localServerName(card)
  const tools = useLocalTools(controller, card)

  return (
    <>
      {/* A plugin owns its server's enabled flag, so the sheet must never offer to pause it. */}
      {card.plugin === undefined ? (
        <AvailabilityCard
          checked={local.serverEnabled === true}
          disabled={!agentControls}
          onChange={next => void controller.setServerEnabled(name, next)}
        />
      ) : null}

      <LocalServerCard
        card={card}
        local={local}
        onAuthenticate={() => void controller.authenticate(name)}
        onOpenPlugins={onOpenPlugins}
      />

      <ToolPermissionsCard card={card} editable={agentControls} onError={onError} onOpen={onOpenTools} tools={tools} />
    </>
  )
}
