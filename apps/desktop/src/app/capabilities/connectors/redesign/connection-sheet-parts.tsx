import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { ConnectorLogo } from '@/components/ui/connector-logo'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  dropdownMenuRow,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { connectorIconUrl } from '@/lib/connector-tools'
import type { McpServerEntry } from '@/lib/mcp-servers'
import { isToolEnabled } from '@/lib/mcp-tool-filter'
import { cn } from '@/lib/utils'
import type { McpToolAnnotations } from '@/ocade'

import { StatusLabel } from '../../../redesign/status-label'
import { canReauthenticate, okProbe, type Probe } from '../../mcp/mcp-status'
import type { McpServersController } from '../../mcp/use-mcp-servers'
import { type AccountOperation, retryable, syncAccountOperation } from '../data/account-operations'
import { localServerName, localWord } from '../derive'
import { facetSummary, toolDisplayName, toolRows } from '../derive-tools'
import type {
  ConnectorCardModel,
  ConnectorWayHosted,
  ConnectorWayLocal,
  ToolInput,
  ToolRowModel,
  ToolsEditorStatus
} from '../types'
import type { SaveResult } from '../use-tools-editor'

import { useConnectionsCopy } from './connections-copy'
import { isKnownFacet, type ToolFacet } from './filter-logic'
import { cardCtaKind } from './taxonomy'

const CARD = 'conn-card'

const CARD_TITLE = 'conn-sheet-section-title text-[length:var(--portal-type-section-size)] font-medium text-(--portal-text-primary)'
const CARD_BODY = 'mt-1 text-[length:var(--portal-type-ui-size)] text-(--portal-text-tertiary)'

const PRIMARY_BUTTON =
  'conn-primary w-full bg-(--portal-surface-brand) text-(--portal-text-on-brand) hover:bg-(--portal-surface-brand-hover)'

export interface SheetBannerState {
  retry?: () => void
  text: string
}

export interface LocalToolsModel {
  onSave: (disabled: string[]) => Promise<SaveResult>
  rows: readonly ToolRowModel[]
  savedDisabled: readonly string[]
  status: ToolsEditorStatus | null
}

export function facetFromMcpAnnotations(annotations?: McpToolAnnotations): ToolFacet | 'unclassified' {
  if (annotations?.destructiveHint === true) {
    return 'destructive'
  }

  if (annotations?.readOnlyHint === true) {
    return 'read'
  }

  if (annotations?.readOnlyHint === false) {
    return 'write'
  }

  return 'unclassified'
}

export function canReauthenticateLocal(
  server: McpServerEntry | undefined,
  local: ConnectorWayLocal | null
): boolean {
  if (canReauthenticate(server)) {
    return true
  }

  return local?.canAuthenticate === true || local?.authType === 'oauth'
}

function localToolsStatus(card: ConnectorCardModel, probe: Probe | undefined): ToolsEditorStatus | null {
  const local = card.ways.local

  if (local?.serverEnabled === false) {
    return 'off'
  }

  if (local?.reason?.key === 'serverNeedsAuth') {
    return 'needsAuth'
  }

  if (probe === undefined || probe === 'probing') {
    return 'loading'
  }

  return probe.ok ? null : 'unavailable'
}

/** Reads a local MCP server's discovered tools and edits its per-tool disable list. */
export function useLocalTools(
  controller: McpServersController,
  card: ConnectorCardModel
): LocalToolsModel {
  const name = localServerName(card)
  const probe = controller.probes[name]
  const entry = controller.servers[name]
  const pluginToolsFilter = card.ways.local?.toolsFilter

  const effectiveEntry = useMemo(
    () => entry ?? (pluginToolsFilter ? { tools: pluginToolsFilter } : undefined),
    [entry, pluginToolsFilter]
  )

  useEffect(() => {
    if (probe === undefined) {
      void controller.runProbe(name)
    }
  }, [controller, name, probe])

  const discovered = useMemo(() => okProbe(probe)?.tools.map(tool => tool.name) ?? [], [probe])

  const inputs = useMemo<ToolInput[]>(
    () =>
      (okProbe(probe)?.tools ?? []).map(tool => ({
        description: tool.description ?? '',
        facet: facetFromMcpAnnotations(tool.annotations),
        name: toolDisplayName(tool.name),
        slug: tool.name
      })),
    [probe]
  )

  const savedDisabled = useMemo(
    () => discovered.filter(tool => effectiveEntry !== undefined && !isToolEnabled(effectiveEntry, tool)),
    [discovered, effectiveEntry]
  )

  const rows = useMemo(() => toolRows(inputs, new Set(savedDisabled)), [inputs, savedDisabled])

  const onSave = useCallback(
    async (disabled: string[]) =>
      (await controller.setServerTools(name, disabled, discovered, pluginToolsFilter)) ? 'saved' : 'failed',
    [controller, discovered, name, pluginToolsFilter]
  )

  return { onSave, rows, savedDisabled, status: localToolsStatus(card, probe) }
}

export function SheetBanner({
  banner,
  busy = false,
  onDismiss
}: {
  banner: SheetBannerState
  busy?: boolean
  onDismiss: () => void
}) {
  const copy = useConnectionsCopy()

  return (
    <div
      className="conn-banner conn-banner-error flex items-start gap-2 rounded-[var(--portal-radius-card)] bg-(--portal-surface-danger) px-3 py-2.5 text-[length:var(--portal-type-ui-size)] text-(--portal-text-danger)"
      role="alert"
    >
      <Codicon className="mt-0.5 shrink-0 text-(--portal-text-danger)" name="warning" size="0.875rem" />
      <p className="min-w-0 flex-1">
        {banner.text}
        {banner.retry ? (
          <button className="conn-retry ms-1" disabled={busy} onClick={banner.retry} type="button">
            {copy.errors.tryAgain}
          </button>
        ) : null}
      </p>
      <Button
        aria-label={copy.sheet.close}
        className="size-6 shrink-0 text-current"
        onClick={onDismiss}
        size="icon-xs"
        variant="ghost"
      >
        <Codicon name="close" size="0.875rem" />
      </Button>
    </div>
  )
}

export interface SheetHeaderProps {
  card: ConnectorCardModel
  connected: boolean
  menu?: ReactNode
  onClose: () => void
}

export function SheetHeader({ card, connected, menu, onClose }: SheetHeaderProps) {
  const copy = useConnectionsCopy()

  return (
    <header className="conn-sheet-header shrink-0 px-6 pt-4 pb-5">
      <div className="flex items-center justify-between">
        <Button
          aria-label={copy.sheet.close}
          className="conn-sheet-close size-[1.875rem]"
          onClick={onClose}
          size="icon-xs"
          variant="ghost"
        >
          <Codicon name="close" size="1rem" />
        </Button>
        {menu}
      </div>

      <div className="mt-2 flex items-center gap-4">
        <span className="conn-sheet-logo">
          <ConnectorLogo
            className="conn-logo-mark"
            connector={{
              iconUrl: card.residency === 'local' ? undefined : connectorIconUrl(card.slug),
              name: card.slug,
              title: card.name
            }}
          />
        </span>
        <div className="conn-sheet-heading">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <SheetTitle asChild>
              <h2 className="conn-sheet-title [font-family:var(--portal-font-display)] leading-none font-light tracking-[var(--portal-tracking-display)] text-(--portal-text-primary)">
                {card.name}
              </h2>
            </SheetTitle>
            {connected ? <StatusLabel tone="ok">{copy.sheet.connected}</StatusLabel> : null}
          </div>
        </div>
      </div>
    </header>
  )
}

export interface HeaderMenuProps {
  onOpenPlugins?: () => void
  onReconnect?: () => void
  onRefreshTools: () => void
  onRemove?: () => void
}

/** A local server's own actions; a hosted app's one action sits on its card. */
export function HeaderMenu({ onOpenPlugins, onReconnect, onRefreshTools, onRemove }: HeaderMenuProps) {
  const copy = useConnectionsCopy()
  const { t } = useI18n()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label={copy.card.menu} className="conn-sheet-menu" size="icon-xs" variant="ghost">
          <Codicon name="ellipsis" size="0.875rem" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="z-(--z-modal-popover)">
        {onReconnect ? (
          <DropdownMenuItem className={dropdownMenuRow} onSelect={onReconnect}>
            {copy.card.reconnect}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem className={dropdownMenuRow} onSelect={onRefreshTools}>
          {copy.card.refreshTools}
        </DropdownMenuItem>
        {onOpenPlugins ? (
          <DropdownMenuItem className={dropdownMenuRow} onSelect={onOpenPlugins}>
            {t.connectorsPage.dialog.openPlugins}
          </DropdownMenuItem>
        ) : null}
        {onRemove ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className={cn(dropdownMenuRow, 'text-(--portal-text-danger) focus:text-(--portal-text-danger)')}
              onSelect={onRemove}
            >
              {copy.card.remove}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AvailabilityCard({
  checked,
  disabled,
  onChange
}: {
  checked: boolean
  disabled: boolean
  onChange: (next: boolean) => void
}) {
  const copy = useConnectionsCopy()

  return (
    <section className={cn(CARD, 'conn-card-availability flex items-center gap-4')}>
      <div className="min-w-0 flex-1">
        <h3 className={CARD_TITLE}>{copy.sheet.availableToAgents}</h3>
        <p className={CARD_BODY}>{copy.sheet.availableSubtitle}</p>
      </div>
      <Switch
        aria-label={copy.sheet.availableToAgents}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </section>
  )
}

export function SignInCard({
  appName,
  busy,
  cta,
  noSignIn,
  onConnect
}: {
  appName: string
  busy: boolean
  cta: string
  noSignIn: boolean
  onConnect: () => void
}) {
  const copy = useConnectionsCopy()

  return (
    <section className={cn(CARD, 'conn-card-signin grid gap-3')}>
      <div>
        <h3 className={CARD_TITLE}>{noSignIn ? `${copy.card.add} ${appName}` : copy.sheet.signInWith(appName)}</h3>
        {noSignIn ? null : <p className={CARD_BODY}>{copy.sheet.signInBody(appName)}</p>}
      </div>
      <Button className={PRIMARY_BUTTON} disabled={busy} loading={busy} onClick={onConnect}>
        {cta}
      </Button>
    </section>
  )
}

export function WaitingCard({
  appName,
  operation,
  onGiveUp,
  onRestart
}: {
  appName: string
  operation: AccountOperation
  onGiveUp: (opId: string) => void
  /** Asks the backend for a link again when this window holds none, or only a dead one. */
  onRestart: () => void
}) {
  const copy = useConnectionsCopy()
  const held = operation.targets.find(target => target.connectUrl)?.connectUrl ?? null
  const link = retryable(operation) ? null : held

  useEffect(() => {
    if (held === null && !operation.settled) {
      void syncAccountOperation(operation.opId)
    }
  }, [held, operation.opId, operation.settled])

  return (
    <section className={cn(CARD, 'conn-card-waiting grid gap-3')}>
      <div>
        <h3 className={CARD_TITLE}>{copy.sheet.finishSignIn}</h3>
        <p className={CARD_BODY}>{copy.sheet.finishSignInBody(appName)}</p>
        <Button
          className="mt-1 h-auto px-0"
          onClick={() => (link ? void window.ocadeDesktop?.openExternal?.(link) : onRestart())}
          size="inline"
          variant="textStrong"
        >
          {copy.sheet.reopenSignIn}
        </Button>
      </div>
      <div className="conn-sheet-actions">
        <Button className={cn(PRIMARY_BUTTON, 'w-auto')} disabled>
          {copy.sheet.waitingFor(appName)}
        </Button>
        <Button onClick={() => onGiveUp(operation.opId)} size="inline" variant="text">
          {copy.sheet.cancelConnection}
        </Button>
      </div>
    </section>
  )
}

export interface HostedConnectionCardProps {
  busy: boolean
  card: ConnectorCardModel
  hosted: ConnectorWayHosted
  onConnect: (reconnect: boolean) => void
  onGiveUp: (opId: string) => void
  operation: AccountOperation | null
}

/** One hosted app: its open sign-in, the offer to connect it, or its state with the way to repair it. */
export function HostedConnectionCard({
  busy,
  card,
  hosted,
  onConnect,
  onGiveUp,
  operation
}: HostedConnectionCardProps) {
  const copy = useConnectionsCopy()
  const { t } = useI18n()

  if (operation && !operation.settled) {
    return (
      <WaitingCard
        appName={card.name}
        onGiveUp={onGiveUp}
        onRestart={() => onConnect(operation.reconnect)}
        operation={operation}
      />
    )
  }

  if (hosted.state === 'available') {
    const noSignIn = cardCtaKind(card) === 'add'

    return (
      <SignInCard
        appName={card.name}
        busy={busy}
        cta={noSignIn ? copy.card.add : copy.card.connect}
        noSignIn={noSignIn}
        onConnect={() => onConnect(false)}
      />
    )
  }

  const words = t.connectorsPage.card
  const { fact, reason } = hosted
  const note = reason ? (reason.text ?? words.reason[reason.key]) : fact ? words.fact.toolsOff(fact.count) : null

  return (
    <section className={cn(CARD, 'conn-card-signin grid gap-3')}>
      <div>
        <h3 className={CARD_TITLE}>{words.state[card.stateWord]}</h3>
        {note ? <p className={CARD_BODY}>{note}</p> : null}
      </div>
      {hosted.state === 'off' ? null : (
        <Button
          className={reason ? PRIMARY_BUTTON : undefined}
          disabled={busy}
          loading={busy}
          onClick={() => onConnect(true)}
          variant={reason ? undefined : 'outline'}
        >
          {copy.card.reconnect}
        </Button>
      )}
    </section>
  )
}

export function LocalServerCard({
  card,
  local,
  onAuthenticate,
  onOpenPlugins
}: {
  card: ConnectorCardModel
  local: ConnectorWayLocal
  onAuthenticate: () => void
  onOpenPlugins?: (plugin: string) => void
}) {
  const copy = useConnectionsCopy()
  const { t } = useI18n()
  const plugin = card.plugin

  return (
    <section className={cn(CARD, 'conn-card-local grid gap-3')}>
      <div>
        <h3 className={CARD_TITLE}>
          {plugin ? t.connectorsPage.dialog.providedByPlugin(plugin) : t.connectorsPage.residencyLocal}
        </h3>
        <p className="mt-1 truncate font-mono text-[length:var(--portal-type-meta-size)] text-(--portal-text-tertiary)">
          {local.target ?? card.slug}
        </p>
        <p className="mt-1 text-[length:var(--portal-type-ui-size)] text-(--portal-text-secondary)">
          {t.connectorsPage.card.state[localWord(local)]}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {local.verb === 'authenticate' ? (
          <Button className={PRIMARY_BUTTON} onClick={onAuthenticate}>
            {t.connectorsPage.card.verb.authenticate}
          </Button>
        ) : null}
        {plugin && onOpenPlugins ? (
          <Button onClick={() => onOpenPlugins(plugin)} size="sm" variant="outline">
            {t.connectorsPage.dialog.openPlugins}
          </Button>
        ) : null}
      </div>
    </section>
  )
}

export interface ToolPermissionsCardProps {
  card: ConnectorCardModel
  editable: boolean
  onError: (message: string) => void
  onOpen: () => void
  tools: LocalToolsModel
}

export function ToolPermissionsCard({ card, editable, onError, onOpen, tools }: ToolPermissionsCardProps) {
  const copy = useConnectionsCopy()
  const { t } = useI18n()
  const [saving, setSaving] = useState<null | string>(null)
  const { rows } = tools
  const facets = useMemo(() => facetSummary(rows), [rows])
  const loading = tools.status === 'loading'
  const reviewCount = loading ? (card.ways.local?.fact?.count ?? 0) : rows.length

  const toggle = async (facet: string, next: boolean) => {
    const disabled = rows.filter(row => (row.facet === facet ? !next : !row.on)).map(row => row.slug)

    setSaving(facet)
    const result = await tools.onSave(disabled)
    setSaving(null)

    if (result === 'failed') {
      onError(t.connectorsPage.tools.saveFailed)
    }
  }

  return (
    <section className={cn(CARD, 'conn-card-tools')}>
      <div className="flex items-center gap-2">
        <h3 className={CARD_TITLE}>{copy.sheet.toolPermissions}</h3>
        <Tip label={copy.sheet.permissionsTooltip(card.name)}>
          <span
            aria-label={copy.sheet.permissionsTooltip(card.name)}
            className="inline-flex text-(--portal-text-tertiary)"
            role="img"
            tabIndex={0}
          >
            <Codicon name="question" size="0.875rem" />
          </span>
        </Tip>
        {!loading || reviewCount > 0 ? (
          <Button className="conn-section-link ms-auto" onClick={onOpen} size="inline" variant="textStrong">
            {copy.sheet.reviewAll(reviewCount)}
          </Button>
        ) : null}
      </div>

      {loading ? (
        <div
          className="mt-2 flex items-center gap-2 py-2 text-[length:var(--portal-type-ui-size)] text-(--portal-text-tertiary)"
          role="status"
        >
          <Codicon className="animate-spin" name="loading" size="0.875rem" />
          <span>{t.connectorsPage.tools.loading}</span>
        </div>
      ) : (
        <ul className="mt-1">
          {facets.map(row => {
            const facet = row.facet
            const danger = facet === 'destructive'
            const known = isKnownFacet(facet)
            const label = known ? copy.badges[facet] : copy.tools.title
            const description = known ? copy.sheet.facetDescriptions[facet] : null

            return (
              <li
                className="flex items-center gap-3 border-t border-(--portal-stroke-divider) py-2 first:border-t-0"
                key={facet}
              >
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      'text-[length:var(--portal-type-body-size)] font-medium',
                      danger ? 'text-(--portal-text-danger)' : 'text-(--portal-text-primary)'
                    )}
                  >
                    {label}
                  </p>
                  <p className="text-[length:var(--portal-type-meta-size)] text-(--portal-text-tertiary)">
                    {copy.sheet.toolsCount(row.total)}
                    {description === null ? null : ` · ${description}`}
                  </p>
                </div>
                <Switch
                  aria-label={label}
                  checked={row.switchState !== 'off'}
                  disabled={!editable || saving !== null}
                  onCheckedChange={next => void toggle(facet, next)}
                  size="xs"
                />
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
