import './connections.css'

import { useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { DisclosureCaret } from '@/components/ui/disclosure-caret'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'

import { StatusLabel } from '../../../redesign/status-label'
import type { McpServersController } from '../../mcp/use-mcp-servers'
import { localServerName } from '../derive'
import { toolDisplayName } from '../derive-tools'
import type { ConnectorCardModel, ToolRowModel, ToolsEditorStatus } from '../types'
import { type ToolsEditor, useToolsEditor } from '../use-tools-editor'

import { canReauthenticateLocal, useLocalTools } from './connection-sheet-parts'
import { ConnectionToolsToolbar } from './connection-tools-filter'
import { type ConnectionsCopy, useConnectionsCopy } from './connections-copy'
import {
  type ConnectionToolsFilterState,
  EMPTY_CONNECTION_TOOLS_FILTER,
  filterConnectionTools,
  isKnownFacet,
  type ToolFacet
} from './filter-logic'

/**
 * One local server's Tools page. The page owns one `ConnectionToolsFilterState` and one
 * `useToolsEditor` draft, so a tool row and the bulk action move the same dirty state and save together.
 */
export interface ConnectionToolsPageProps {
  agentControls: boolean
  card: ConnectorCardModel
  controller: McpServersController
  onBack: () => void
  onOpenPlugins?: (plugin: string) => void
  onRemoveLocalServer?: () => void
}

export function ConnectionToolsPage({
  agentControls,
  card,
  controller,
  onBack,
  onOpenPlugins,
  onRemoveLocalServer
}: ConnectionToolsPageProps) {
  const copy = useConnectionsCopy()
  const name = localServerName(card)
  const plugin = card.plugin
  const { onSave, rows, savedDisabled, status } = useLocalTools(controller, card)
  const editor = useToolsEditor({ editorKey: name, onSave, savedDisabled, status, tools: rows })
  const [filter, setFilter] = useState<ConnectionToolsFilterState>(EMPTY_CONNECTION_TOOLS_FILTER)

  const phase = editor.phase
  const ready = phase === 'ready' || phase === 'saving'
  const onCount = rows.filter(tool => editor.isOn(tool.slug)).length

  const subtitle =
    agentControls && ready && rows.length > 0
      ? copy.tools.pageSummary(onCount, rows.length, card.name)
      : copy.tools.subtitle(card.name)

  const reconnect = () => void controller.authenticate(name)

  return (
    <section className="conn-tools-page" data-slot="connection-tools-page">
      <button className="conn-back-link" onClick={onBack} type="button">
        <Codicon aria-hidden className="conn-back-glyph" name="arrow-left" size="0.875rem" /> {card.name}
      </button>

      <header className="conn-tools-header">
        <div className="conn-tools-title-row">
          <h1 className="conn-tools-title">{copy.tools.pageTitle(card.name)}</h1>
          <StatusLabel tone="ok">{copy.card.connected}</StatusLabel>
          <ToolsMenu
            copy={copy}
            onOpenPlugins={plugin && onOpenPlugins ? () => onOpenPlugins(plugin) : undefined}
            onReconnect={canReauthenticateLocal(controller.servers[name], card.ways.local) ? reconnect : undefined}
            onRefresh={() => void controller.runProbe(name, { refresh: true })}
            onRemove={plugin === undefined ? onRemoveLocalServer : undefined}
          />
        </div>
        <p className="conn-tools-subtitle">{subtitle}</p>
      </header>

      {phase === 'ready' || phase === 'saving' ? (
        rows.length === 0 ? (
          <EmptyState
            className="conn-tools-empty"
            description={copy.tools.emptyBody}
            title={copy.tools.emptyTitle}
          />
        ) : (
          <>
            <ConnectionToolsToolbar
              appName={card.name}
              filter={filter}
              onFilterChange={patch => setFilter(previous => ({ ...previous, ...patch }))}
              tools={rows}
            />
            <ConnectionToolsBody
              canEdit={agentControls}
              copy={copy}
              editor={editor}
              filter={filter}
              onClearFilter={() => setFilter(EMPTY_CONNECTION_TOOLS_FILTER)}
              rows={rows}
            />
            <ToolsSaveBar copy={copy} editor={editor} />
          </>
        )
      ) : (
        <ToolsStatus
          card={card}
          copy={copy}
          onReconnect={reconnect}
          phase={phase}
          retry={() => void controller.runProbe(name)}
        />
      )}
    </section>
  )
}

function ToolsMenu({
  copy,
  onOpenPlugins,
  onReconnect,
  onRefresh,
  onRemove
}: {
  copy: ConnectionsCopy
  onOpenPlugins?: () => void
  onReconnect?: () => void
  onRefresh: () => void
  onRemove?: () => void
}) {
  const { t } = useI18n()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label={copy.card.menu} className="conn-tools-menu ml-auto" size="icon-sm" variant="ghost">
          <Codicon aria-hidden name="ellipsis" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onReconnect ? <DropdownMenuItem onSelect={onReconnect}>{copy.card.reconnect}</DropdownMenuItem> : null}
        <DropdownMenuItem onSelect={onRefresh}>{copy.card.refreshTools}</DropdownMenuItem>
        {onOpenPlugins ? (
          <DropdownMenuItem onSelect={onOpenPlugins}>{t.connectorsPage.dialog.openPlugins}</DropdownMenuItem>
        ) : null}
        {onRemove ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onRemove} variant="destructive">
              {copy.card.remove}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

interface ToolsStatusProps {
  card: ConnectorCardModel
  copy: ConnectionsCopy
  onReconnect: () => void
  phase: ToolsEditorStatus
  retry: () => void
}

function ToolsStatus({ card, copy, onReconnect, phase, retry }: ToolsStatusProps) {
  const { t } = useI18n()
  const strings = t.connectorsPage.tools

  if (phase === 'loading') {
    return <ToolsSkeleton copy={copy} />
  }

  if (phase === 'unavailable') {
    return (
      <EmptyState
        action={
          <Button className="conn-cta-btn is-manage" onClick={retry} size="sm" variant="outline">
            {copy.errors.tryAgain}
          </Button>
        }
        className="conn-tools-error"
        description={copy.tools.errorBody}
        title={copy.tools.errorTitle}
      />
    )
  }

  if (phase === 'needsAuth') {
    return (
      <EmptyState
        action={
          <Button className="conn-primary" onClick={onReconnect} size="sm" variant="default">
            {copy.card.reconnect}
          </Button>
        }
        className="conn-tools-error"
        description={strings.needsAuthBody}
        title={strings.needsAuthTitle(card.name)}
      />
    )
  }

  return (
    <EmptyState
      className="conn-tools-empty"
      description={strings.offBody}
      title={strings.offTitle(card.name)}
    />
  )
}

function ToolsSkeleton({ copy }: { copy: ConnectionsCopy }) {
  return (
    <div aria-busy className="conn-tools-skeleton" role="status">
      <span className="sr-only">{copy.tools.loading}</span>
      {[0, 1, 2, 3, 4, 5].map(row => (
        <span className="conn-tools-skeleton-row" data-slot="skeleton" key={row} />
      ))}
    </div>
  )
}

interface ConnectionToolsBodyProps {
  canEdit: boolean
  copy: ConnectionsCopy
  editor: ToolsEditor
  filter: ConnectionToolsFilterState
  onClearFilter: () => void
  rows: readonly ToolRowModel[]
}

function ConnectionToolsBody({
  canEdit,
  copy,
  editor,
  filter,
  onClearFilter,
  rows
}: ConnectionToolsBodyProps) {
  const filtered = useMemo(() => filterConnectionTools(rows, filter), [filter, rows])

  if (filtered.length === 0) {
    return (
      <EmptyState
        action={
          <Button className="conn-cta-btn is-manage" onClick={onClearFilter} size="sm" variant="outline">
            {copy.toolFilters.clear}
          </Button>
        }
        className="conn-tools-empty"
        description={copy.tools.noResultsBody}
        title={copy.tools.noResultsTitle}
      />
    )
  }

  const onCount = filtered.filter(tool => editor.isOn(tool.slug)).length
  const allOn = onCount === filtered.length
  const action = allOn ? copy.bulk.turnAllOff : onCount === 0 ? copy.bulk.turnAllOn : copy.bulk.someOn

  // "Some on" turns every listed tool on, as its label promises.
  const turnAll = () => {
    for (const tool of filtered) {
      if (editor.isOn(tool.slug) === allOn) {
        editor.toggle(tool.slug)
      }
    }
  }

  return (
    <div className="conn-tools-groups">
      <section className="conn-tools-group" data-slot="connection-tools-group">
        <header className="conn-tools-group-header">
          <h2 className="conn-tools-group-title">{`${copy.tools.title} (${filtered.length})`}</h2>
          {canEdit ? (
            <button
              aria-label={`${allOn ? copy.bulk.turnAllOff : copy.bulk.turnAllOn}: ${copy.tools.title}`}
              className="conn-tools-group-action"
              onClick={turnAll}
              type="button"
            >
              {action}
            </button>
          ) : null}
        </header>

        <div className="conn-tools-group-card">
          {filtered.map(tool => (
            <ToolRowItem canEdit={canEdit} copy={copy} editor={editor} key={tool.slug} tool={tool} />
          ))}
        </div>
      </section>
    </div>
  )
}

const FACET_BADGES: Record<ToolFacet, { className: string; symbol: string }> = {
  destructive: { className: 'conn-badge conn-badge-destructive', symbol: '▲' },
  read: { className: 'conn-badge conn-badge-read', symbol: '○' },
  write: { className: 'conn-badge conn-badge-write', symbol: '◐' }
}

function ToolRowItem({
  canEdit,
  copy,
  editor,
  tool
}: {
  canEdit: boolean
  copy: ConnectionsCopy
  editor: ToolsEditor
  tool: ToolRowModel
}) {
  const [expanded, setExpanded] = useState(false)
  const onToggleExpanded = () => setExpanded(previous => !previous)
  const { t } = useI18n()
  const strings = t.connectorsPage.tools
  const name = toolDisplayName(tool.name || tool.slug)
  const on = editor.isOn(tool.slug)

  const badge =
    on && isKnownFacet(tool.facet)
      ? { ...FACET_BADGES[tool.facet], label: copy.badges[tool.facet] }
      : null

  return (
    <div className="conn-tools-row" data-off={on ? undefined : ''} data-tool={tool.slug}>
      <div className="conn-tools-row-main">
        <button
          aria-expanded={expanded}
          aria-label={expanded ? strings.hideDetails(name) : strings.showDetails(name)}
          className="conn-tool-chevron"
          onClick={onToggleExpanded}
          type="button"
        >
          <DisclosureCaret open={expanded} />
        </button>

        <button
          aria-expanded={expanded}
          className="conn-tool-name-button"
          onClick={onToggleExpanded}
          type="button"
        >
          <span className="conn-tool-name">{name}</span>
        </button>

        <span className="conn-tools-row-badge">
          {badge ? (
            <span className={badge.className}>
              <span aria-hidden>{badge.symbol}</span> {badge.label}
            </span>
          ) : on ? null : (
            <span className="conn-badge conn-badge-off">{copy.badges.off}</span>
          )}
        </span>

        <span className="conn-tools-switch">
          <Switch
            aria-label={on ? strings.turnToolOff(tool.name) : strings.turnToolOn(tool.name)}
            checked={on}
            disabled={!canEdit}
            onCheckedChange={() => editor.toggle(tool.slug)}
          />
        </span>
      </div>

      {expanded ? (
        <div className="conn-tool-details">
          {tool.description.trim() === '' ? null : (
            <p className="conn-tool-description">{tool.description}</p>
          )}
          <code className="conn-tool-slug">
            {copy.tools.toolNamePrefix} {tool.slug}
          </code>
        </div>
      ) : null}
    </div>
  )
}

function ToolsSaveBar({ copy, editor }: { copy: ConnectionsCopy; editor: ToolsEditor }) {
  const { t } = useI18n()
  const changed = editor.counts.off + editor.counts.backOn
  const saving = editor.phase === 'saving'

  return (
    <>
      {editor.saveFailed ? (
        <div className="conn-conflict-bar" role="alert">
          <div className="conn-conflict-copy">
            <p className="conn-conflict-title">{t.connectorsPage.tools.saveFailed}</p>
          </div>
        </div>
      ) : null}

      {editor.dirty ? (
        <div aria-label={copy.tools.unsavedChanges(changed)} className="conn-save-bar" role="region">
          <span className="conn-save-count">{copy.tools.unsavedChanges(changed)}</span>
          <div className="conn-save-actions">
            <Button
              className="conn-cta-btn is-manage"
              disabled={saving}
              onClick={editor.discard}
              size="sm"
              variant="ghost"
            >
              {copy.bulk.discard}
            </Button>
            <Button
              className="conn-primary"
              loading={saving}
              onClick={() => void editor.save()}
              size="sm"
              variant="default"
            >
              {copy.bulk.save}
            </Button>
          </div>
        </div>
      ) : null}
    </>
  )
}
