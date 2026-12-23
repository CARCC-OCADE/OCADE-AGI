import './connections.css'

import { useStore } from '@nanostores/react'
import { useEffect, useMemo, useState } from 'react'

import type { ProfileScope } from '@/ocade'
import { $interfaceMode } from '@/store/interface-mode'

import type { McpServersController } from '../../mcp/use-mcp-servers'
import type { WriteOutcome } from '../data/mutations'
import { cardKey } from '../derive'
import type { ConnectorCardModel } from '../types'

import { ConnectionsCategoryDetail } from './category-detail'
import { ConnectionSheet } from './connection-sheet'
import { ConnectionToolsPage } from './connection-tools-page'
import { ConnectionsDirectoryRedesign } from './connections-directory'
import { type ConnectionsFilterState, EMPTY_CONNECTIONS_FILTER } from './filter-logic'
import { cardCtaKind, type ConnectionCategoryId, type ConnectionInterfaceMode } from './taxonomy'

export interface ConnectionsViewProps {
  addDisabled?: boolean
  agentControls: boolean
  busyKey?: null | string
  cards: readonly ConnectorCardModel[]
  controller: McpServersController
  hostedFailed?: boolean
  loading?: boolean
  onAddServer?: () => void
  onCloseCard: () => void
  onConnect: (card: ConnectorCardModel, reconnect: boolean) => Promise<WriteOutcome>
  onGiveUp: (opId: string) => void
  onOpenCard: (card: ConnectorCardModel) => void
  onOpenPlugins?: (plugin: string) => void
  onRemoveLocalServer: (card: ConnectorCardModel) => void
  onRetryHosted?: () => void
  /** A category See-All page or an app's Tools page owns the page header while open. */
  onSubviewChange?: (inSubview: boolean) => void
  onVerb: (card: ConnectorCardModel) => void
  /** The app drawer this page opens; the parent keys it, so route links and sign-ins can open it. */
  openCard: ConnectorCardModel | null
  profile: ProfileScope
}

/**
 * The portal shell's Connections page: the directory, a category's See-All page,
 * and one app's Tools page share one filter and one drill-down. The page takes
 * its Simple/Advanced ordering from the window's interface mode, and defers
 * every connect and install to the Connectors tab that owns them.
 */
export function ConnectionsView({
  addDisabled = false,
  agentControls,
  busyKey = null,
  cards,
  controller,
  hostedFailed = false,
  loading = false,
  onAddServer,
  onCloseCard,
  onConnect,
  onGiveUp,
  onOpenCard,
  onOpenPlugins,
  onRemoveLocalServer,
  onRetryHosted,
  onSubviewChange,
  onVerb,
  openCard,
  profile
}: ConnectionsViewProps) {
  const interfaceMode = useStore($interfaceMode)
  const mode: ConnectionInterfaceMode = interfaceMode === 'advanced' ? 'advanced' : 'simple'
  const [filter, setFilter] = useState<ConnectionsFilterState>(EMPTY_CONNECTIONS_FILTER)
  const [activeCategory, setActiveCategory] = useState<ConnectionCategoryId | null>(null)
  const [toolsCardKey, setToolsCardKey] = useState<null | string>(null)

  const toolsCard = useMemo(
    () => (toolsCardKey === null ? null : (cards.find(card => cardKey(card) === toolsCardKey) ?? null)),
    [cards, toolsCardKey]
  )

  const inSubview = activeCategory !== null || toolsCard !== null

  useEffect(() => {
    onSubviewChange?.(inSubview)
  }, [inSubview, onSubviewChange])

  useEffect(() => () => onSubviewChange?.(false), [onSubviewChange])

  useEffect(() => {
    setActiveCategory(null)
    setToolsCardKey(null)
  }, [profile])

  const openToolsPage = (card: ConnectorCardModel) => {
    setToolsCardKey(cardKey(card))
    onCloseCard()
  }

  const handleCta = (card: ConnectorCardModel) => {
    if (cardCtaKind(card) === 'manage') {
      onOpenCard(card)

      return
    }

    // Connect starts the operation and opens the drawer itself.
    onVerb(card)
  }

  return (
    <>
      {toolsCard !== null ? (
        <ConnectionToolsPage
          agentControls={agentControls}
          card={toolsCard}
          controller={controller}
          key={cardKey(toolsCard)}
          onBack={() => setToolsCardKey(null)}
          onOpenPlugins={onOpenPlugins}
          onRemoveLocalServer={() => onRemoveLocalServer(toolsCard)}
        />
      ) : activeCategory !== null ? (
        <ConnectionsCategoryDetail
          busyKey={busyKey}
          cards={cards}
          category={activeCategory}
          filter={filter}
          mode={mode}
          onBack={() => setActiveCategory(null)}
          onCtaClick={handleCta}
          onFilterChange={setFilter}
          onOpenCard={onOpenCard}
        />
      ) : (
        <ConnectionsDirectoryRedesign
          addDisabled={addDisabled}
          busyKey={busyKey}
          cards={cards}
          filter={filter}
          hideHeader
          hostedFailed={hostedFailed}
          loading={loading}
          mode={mode}
          onAddServer={onAddServer}
          onCtaClick={handleCta}
          onFilterChange={setFilter}
          onOpenCard={onOpenCard}
          onRetryHosted={onRetryHosted}
          onSelectCategory={setActiveCategory}
        />
      )}

      {toolsCard === null && openCard !== null ? (
        <ConnectionSheet
          agentControls={agentControls}
          card={openCard}
          controller={controller}
          key={cardKey(openCard)}
          onClose={onCloseCard}
          onConnect={reconnect => onConnect(openCard, reconnect)}
          onGiveUp={onGiveUp}
          onOpenPlugins={onOpenPlugins}
          onOpenToolsPage={openToolsPage}
          onRemoveLocalServer={() => onRemoveLocalServer(openCard)}
          profile={profile}
        />
      ) : null}
    </>
  )
}
