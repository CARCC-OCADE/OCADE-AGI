import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { capabilityScoped } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import type { OcadeGateway, ProfileScope } from '@/ocade'

import { useMcpServers } from '../mcp/use-mcp-servers'
import { AgentCapabilityBanner } from '../ui/agent-capability'
import { useAgentCapabilityCopy } from '../ui/agent-capability-copy'

import { AddServerDialog } from './add-dialog'
import { AgentConnectors } from './agent-connectors'
import { ConnectorsDirectory } from './connectors-directory'
import { $accountOperations, withOpenSignIns } from './data/account-operations'
import { claimRouteLink } from './data/deep-link'
import { useHostedActions } from './data/hosted-actions'
import { joinLocalServers } from './data/join'
import { seedLocalServers, startConnectorPersistence, storeLocalServers } from './data/persist'
import { useHostedConnectors, usePluginServers } from './data/queries'
import { cardKey, deriveCards, EMPTY_CONNECTORS_FILTER, hostedCardKey, localServerName } from './derive'
import { HostedConnectorDialog } from './hosted-dialog'
import { LocalConnectorDialog } from './local-dialog'
import { RemoveServerConfirm } from './local-slots'
import { ConnectionsView } from './redesign/connections-view'
import { openToolsList, resetOpenedTools } from './tools-summary'
import type { ConnectorCardModel, ConnectorsFilter } from './types'

const toolsListKey = (card: ConnectorCardModel) => (card.residency === 'local' ? localServerName(card) : card.slug)

export interface ConnectorsTabProps {
  gateway: OcadeGateway | null
  profile: ProfileScope
  agentControls?: boolean
  /** The agent whose connectors these are, where the page can show more than one agent's. */
  ownerLabel?: string
  agentLayout?: boolean
  /** The portal shell's redesigned Connections page rather than the classic directory. */
  redesignLayout?: boolean
  /** The redesigned page entered a category See-All or an app's Tools page. */
  onSubviewChange?: (inSubview: boolean) => void
}

export function ConnectorsTab({
  gateway,
  profile,
  agentControls = true,
  agentLayout = false,
  ownerLabel,
  redesignLayout = false,
  onSubviewChange
}: ConnectorsTabProps) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const copy = t.connectorsPage
  const agentCopy = useAgentCapabilityCopy()

  const hosted = useHostedConnectors(profile)
  const pluginServers = usePluginServers(profile)
  const mcp = useMcpServers({ gateway, pluginServers, profile })
  const operations = useStore($accountOperations)

  const [filter, setFilter] = useState<ConnectorsFilter>(EMPTY_CONNECTORS_FILTER)
  const [openKey, setOpenKey] = useState<null | string>(null)

  const hostedActions = useHostedActions(profile, { onStarted: card => setOpenKey(cardKey(card)) })

  const [addOpen, setAddOpen] = useState(false)
  const [removeServer, setRemoveServer] = useState<null | ConnectorCardModel>(null)

  const local = useMemo(
    () =>
      joinLocalServers({
        servers: mcp.servers,
        status: mcp.statuses,
        toolCounts: mcp.toolCounts,
        usage: mcp.usageByServer
      }),
    [mcp.servers, mcp.statuses, mcp.toolCounts, mcp.usageByServer]
  )

  const lastKnownServers = useMemo(() => seedLocalServers(profile), [profile])

  const servers = useMemo(
    () => [...(mcp.configLoading ? lastKnownServers : local), ...pluginServers],
    [lastKnownServers, local, mcp.configLoading, pluginServers]
  )

  useEffect(() => {
    if (!mcp.configLoading) {
      storeLocalServers(profile, local)
    }
  }, [local, mcp.configLoading, profile])

  const cards = useMemo(
    () => deriveCards({ hosted: withOpenSignIns(hosted.rows, operations, profile), local: servers }),
    [hosted.rows, operations, profile, servers]
  )

  useEffect(startConnectorPersistence, [])

  useEffect(() => {
    resetOpenedTools()
  }, [profile])

  const openCard = useMemo(() => cards.find(card => cardKey(card) === openKey) ?? null, [cards, openKey])

  useOpenFromRoute(cards, profile, setOpenKey)

  const runVerb = (card: ConnectorCardModel) => {
    if (hostedActions.runHostedVerb(card)) {
      return
    }

    if (card.verb === 'authenticate') {
      void mcp.authenticate(localServerName(card))

      return
    }

    setOpenKey(cardKey(card))
  }

  const busySlug = hostedActions.busySlug
  const busyKey = busySlug === null ? null : hostedCardKey(busySlug)

  const loading = (hosted.phase === 'loading' || mcp.configLoading) && cards.length === 0

  const onServerToggle = agentControls
    ? (card: ConnectorCardModel, next: boolean) => {
        if (card.plugin === undefined) {
          void mcp.setServerEnabled(localServerName(card), next)
        }
      }
    : undefined

  const redesigned = redesignLayout && !agentLayout

  const { pathname, search } = useLocation()

  const openPluginSettings = useCallback(
    (plugin: string) => {
      const params = new URLSearchParams(search)
      params.set('tab', 'plugins')
      params.set('plugin', plugin)
      const { connectionId, profile: explicitProfile } = capabilityScoped(profile)

      if (explicitProfile) {
        params.set('agentProfile', explicitProfile)
      }

      if (connectionId) {
        params.set('connection', connectionId)
      }

      const targetPath = pathname === '/connections' ? '/capabilities' : pathname
      navigate({ pathname: targetPath, search: `?${params.toString()}` })
    },
    [navigate, pathname, profile, search]
  )

  return (
    <div
      className={
        agentLayout ? 'agent-capability-list' : 'capabilities-page flex h-full min-h-0 flex-col gap-3 pt-5 pb-2'
      }
    >
      {agentLayout ? (
        <>
          <AgentCapabilityBanner
            action={
              <Button onClick={() => navigate('/capabilities?tab=connectors')} variant="outline">
                {agentCopy.connectors.browse}
              </Button>
            }
            description={agentCopy.connectors.bannerBody}
            title={agentCopy.connectors.bannerTitle}
          />
          <AgentConnectors
            addDisabled={mcp.profilePending}
            busyKey={busyKey}
            cards={cards}
            filter={filter}
            hostedFailed={hosted.phase === 'failed'}
            loading={loading}
            onAddServer={() => setAddOpen(true)}
            onFilterChange={setFilter}
            onOpen={card => setOpenKey(cardKey(card))}
            onRetryHosted={hosted.refetch}
            onServerToggle={onServerToggle}
            onVerb={runVerb}
            selectedKey={openKey}
          />
        </>
      ) : redesigned ? (
        <ConnectionsView
          addDisabled={mcp.profilePending}
          agentControls={agentControls}
          busyKey={busyKey}
          cards={cards}
          controller={mcp}
          hostedFailed={hosted.phase === 'failed'}
          loading={loading}
          onAddServer={() => setAddOpen(true)}
          onCloseCard={() => setOpenKey(null)}
          onConnect={hostedActions.connect}
          onGiveUp={hostedActions.giveUp}
          onOpenCard={card => setOpenKey(cardKey(card))}
          onOpenPlugins={openPluginSettings}
          onRemoveLocalServer={setRemoveServer}
          onRetryHosted={hosted.refetch}
          onSubviewChange={onSubviewChange}
          onVerb={runVerb}
          openCard={openCard}
          profile={profile}
        />
      ) : (
        <ConnectorsDirectory
          addYourOwn={
            <Button disabled={mcp.profilePending} onClick={() => setAddOpen(true)} size="xs" variant="outline">
              {copy.add.action}
            </Button>
          }
          busyKey={busyKey}
          cards={cards}
          filter={filter}
          hostedFailed={hosted.phase === 'failed'}
          loading={loading}
          onFilterChange={setFilter}
          onOpen={card => setOpenKey(cardKey(card))}
          onRetryHosted={hosted.refetch}
          onServerToggle={onServerToggle}
          onVerb={runVerb}
          owner={ownerLabel ? t.skills.plugins.halfAgentIn(ownerLabel) : undefined}
          selectedKey={openKey}
        />
      )}

      {!redesigned && openCard && openCard.ways.hosted === null ? (
        <LocalConnectorDialog
          agentControls={agentControls}
          card={openCard}
          controller={mcp}
          onClose={() => setOpenKey(null)}
          onRemoveServer={() => setRemoveServer(openCard)}
          profile={profile}
        />
      ) : null}

      {!redesigned && openCard?.ways.hosted ? (
        <HostedConnectorDialog
          card={openCard}
          connecting={busySlug === openCard.slug}
          onClose={() => setOpenKey(null)}
          onGiveUp={hostedActions.giveUp}
          onRetry={operation => hostedActions.retry(openCard, operation)}
          onVerb={() => runVerb(openCard)}
          profile={profile}
        />
      ) : null}

      <AddServerDialog controller={mcp} onOpenChange={setAddOpen} open={addOpen} profile={profile} />

      <RemoveServerConfirm
        card={removeServer}
        controller={mcp}
        onClose={() => setRemoveServer(null)}
        onRemoved={() => setOpenKey(null)}
      />
    </div>
  )
}

function useOpenFromRoute(
  cards: readonly ConnectorCardModel[],
  scope: ProfileScope,
  open: (key: string) => void
): void {
  const { hash, key: locationKey, pathname, search } = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    const params = new URLSearchParams(search)
    const server = params.get('server')
    const slug = params.get('connector')

    if (!server && !slug) {
      return
    }

    const target = server
      ? cards.find(card => card.residency === 'local' && card.slug === server)
      : cards.find(card => card.slug === slug)

    // A tab for another profile leaves the link to the page once it takes the link's scope, and of two
    // mounted pages (one docked) only one acts on it.
    if (!target || !claimRouteLink(locationKey, params, scope)) {
      return
    }

    if (params.get('tool')) {
      openToolsList(toolsListKey(target))
    }

    open(cardKey(target))
    params.delete('server')
    params.delete('connector')
    params.delete('tool')
    params.delete('profile')
    params.delete('connection')

    const query = params.toString()
    navigate({ hash, pathname, search: query ? `?${query}` : '' }, { replace: true })
  }, [cards, hash, locationKey, navigate, open, pathname, scope, search])
}
