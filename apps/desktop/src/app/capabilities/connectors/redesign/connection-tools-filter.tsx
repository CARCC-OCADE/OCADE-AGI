import './connections.css'

import { useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

import type { ToolRowModel } from '../types'

import { type ConnectionsCopy, useConnectionsCopy } from './connections-copy'
import { onFilterGroupKeyDown, useSlashShortcut } from './connections-filter'
import {
  activeToolsChipCount,
  CONNECTION_TOOL_FACETS,
  type ConnectionToolsFilterState,
  filterConnectionTools,
  toggleToolFacetFilter
} from './filter-logic'

/**
 * Search, the Tool Filter popover (Figma `1565:31077`) and the active-chip row
 * (`1565:30694`) for the per-app Tools page. All state lives with the page: this
 * module only reads a `ConnectionToolsFilterState` and patches it.
 */

type FilterPatch = Partial<ConnectionToolsFilterState>

interface FacetCounts {
  all: number
  destructive: number
  read: number
  write: number
}

interface StatusCounts {
  off: number
  on: number
}

export interface ConnectionToolsToolbarProps {
  appName: string
  filter: ConnectionToolsFilterState
  onFilterChange: (patch: FilterPatch) => void
  tools: readonly ToolRowModel[]
}

export function ConnectionToolsToolbar({
  appName,
  filter,
  onFilterChange,
  tools
}: ConnectionToolsToolbarProps) {
  const copy = useConnectionsCopy()
  const field = useRef<HTMLInputElement>(null)

  useSlashShortcut(field)

  const filteredCount = useMemo(() => filterConnectionTools(tools, filter).length, [filter, tools])
  const chipCount = activeToolsChipCount(filter)
  const clearChips = () => onFilterChange({ facets: [], status: 'any' })

  return (
    <div className="conn-tools-toolbar" data-slot="connection-tools-toolbar">
      <div className="conn-tools-search">
        <Codicon aria-hidden name="search" size="1rem" />
        <input
          aria-label={copy.tools.searchAppTools(appName)}
          autoComplete="off"
          className="conn-tools-search-input"
          onChange={event => onFilterChange({ query: event.target.value })}
          onKeyDown={event => {
            if (event.key === 'Escape' && filter.query.length > 0) {
              event.preventDefault()
              event.stopPropagation()
              onFilterChange({ query: '' })
            }
          }}
          placeholder={copy.tools.searchAppTools(appName)}
          ref={field}
          spellCheck={false}
          type="text"
          value={filter.query}
        />
        {filter.query.length > 0 ? (
          <button
            aria-label={copy.search.clear}
            className="conn-search-clear"
            onClick={() => {
              onFilterChange({ query: '' })
              field.current?.focus()
            }}
            type="button"
          >
            <Codicon aria-hidden name="close" size="0.875rem" />
          </button>
        ) : (
          <Kbd aria-hidden size="sm">
            /
          </Kbd>
        )}
      </div>

      <ToolFilterPopover
        copy={copy}
        filter={filter}
        filteredCount={filteredCount}
        onFilterChange={onFilterChange}
        tools={tools}
      />

      {chipCount > 0 ? (
        <ActiveToolsChips
          copy={copy}
          filter={filter}
          onClear={clearChips}
          onFilterChange={onFilterChange}
        />
      ) : null}
    </div>
  )
}

function countFacets(tools: readonly ToolRowModel[]): FacetCounts {
  const counts: FacetCounts = { all: tools.length, destructive: 0, read: 0, write: 0 }

  for (const tool of tools) {
    if (tool.facet === 'read' || tool.facet === 'write' || tool.facet === 'destructive') {
      counts[tool.facet] += 1
    }
  }

  return counts
}

function countStatus(tools: readonly ToolRowModel[]): StatusCounts {
  const on = tools.filter(tool => tool.on).length

  return { off: tools.length - on, on }
}

interface ToolFilterPopoverProps {
  copy: ConnectionsCopy
  filter: ConnectionToolsFilterState
  filteredCount: number
  onFilterChange: (patch: FilterPatch) => void
  tools: readonly ToolRowModel[]
}

function ToolFilterPopover({ copy, filter, filteredCount, onFilterChange, tools }: ToolFilterPopoverProps) {
  const [open, setOpen] = useState(false)

  const facetCounts = useMemo(() => countFacets(tools), [tools])
  const statusCounts = useMemo(() => countStatus(tools), [tools])
  const chipCount = activeToolsChipCount(filter)
  const clearAll = () => onFilterChange({ facets: [], status: 'any' })

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <Button
          className={chipCount > 0 ? 'conn-tools-filter-button is-active' : 'conn-tools-filter-button'}
          size="sm"
          variant="outline"
        >
          <Codicon aria-hidden name="filter" size="0.875rem" />
          {chipCount > 0 ? `${copy.tools.filter} (${chipCount})` : copy.tools.filter}
        </Button>
      </PopoverTrigger>

      <PopoverContent align="end" className="conn-filter-popover" variant="menu">
        <div className="conn-filter-form">
          <div className="conn-filter-head">
            <span className="conn-filter-title">{copy.tools.filter}</span>
            <Button className="conn-filter-clear" onClick={clearAll} size="xs" variant="text">
              {copy.toolFilters.clear}
            </Button>
          </div>

          {(() => {
            const visibleFacets = CONNECTION_TOOL_FACETS.filter(
              facet => facetCounts[facet] > 0 || filter.facets.includes(facet)
            )

            if (visibleFacets.length === 0) {
              return null
            }

            return (
              <section className="conn-filter-section">
                <span className="conn-filter-label">{copy.tools.whatItDoes}</span>
                <p className="conn-filter-hint">{copy.tools.whatItDoesHint}</p>
                <div aria-label={copy.tools.whatItDoes} className="conn-filter-grid" role="group">
                  <FacetOption
                    checked={filter.facets.length === 0}
                    count={facetCounts.all}
                    label={copy.toolFilters.all}
                    onToggle={() => onFilterChange({ facets: [] })}
                  />
                  {visibleFacets.map(facet => (
                    <FacetOption
                      checked={filter.facets.includes(facet)}
                      count={facetCounts[facet]}
                      key={facet}
                      label={copy.badges[facet]}
                      onToggle={() =>
                        onFilterChange({
                          facets: toggleToolFacetFilter(filter.facets, facet, CONNECTION_TOOL_FACETS)
                        })
                      }
                    />
                  ))}
                </div>
              </section>
            )
          })()}

          <section className="conn-filter-section">
            <span className="conn-filter-label">{copy.toolFilters.status}</span>
            <p className="conn-filter-hint">{copy.filters.chooseOne}</p>
            <div
              aria-label={copy.toolFilters.status}
              className="conn-filter-status"
              onKeyDown={onFilterGroupKeyDown}
              role="radiogroup"
            >
              <StatusPill
                checked={filter.status === 'any'}
                label={copy.filters.statusAny}
                onSelect={() => onFilterChange({ status: 'any' })}
              />
              <StatusPill
                checked={filter.status === 'on'}
                count={statusCounts.on}
                label={copy.tools.on}
                onSelect={() => onFilterChange({ status: 'on' })}
              />
              <StatusPill
                checked={filter.status === 'off'}
                count={statusCounts.off}
                label={copy.tools.off}
                onSelect={() => onFilterChange({ status: 'off' })}
              />
            </div>
          </section>

          <Button className="conn-filter-apply" onClick={() => setOpen(false)} size="sm" variant="default">
            {copy.tools.showTools(filteredCount)}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function FacetOption({
  checked,
  count,
  label,
  onToggle
}: {
  checked: boolean
  count: number
  label: string
  onToggle: () => void
}) {
  return (
    <button
      aria-checked={checked}
      className="conn-filter-option conn-check"
      onClick={onToggle}
      role="checkbox"
      type="button"
    >
      <span aria-hidden className="conn-check-mark">
        {checked ? <Codicon name="check" size="0.75rem" /> : null}
      </span>
      <span className="flex-1">{label}</span>
      <span className="conn-filter-count">{count}</span>
    </button>
  )
}

function StatusPill({
  checked,
  count,
  label,
  onSelect
}: {
  checked: boolean
  count?: number
  label: string
  onSelect: () => void
}) {
  return (
    <button
      aria-checked={checked}
      className="conn-filter-pill"
      data-selected={checked ? '' : undefined}
      onClick={onSelect}
      role="radio"
      type="button"
    >
      {label}
      {count === undefined ? null : <span className="conn-filter-count">{count}</span>}
    </button>
  )
}

interface ActiveToolsChipsProps {
  copy: ConnectionsCopy
  filter: ConnectionToolsFilterState
  onClear: () => void
  onFilterChange: (patch: FilterPatch) => void
}

function ActiveToolsChips({ copy, filter, onClear, onFilterChange }: ActiveToolsChipsProps) {
  const statusLabel = filter.status === 'on' ? copy.tools.on : copy.tools.off

  return (
    <div className="conn-tools-chips basis-full" data-slot="connection-tools-chips">
      {filter.facets.length === 0 ? null : (
        <span className="conn-chips-label">{copy.tools.permissionChipLabel}</span>
      )}
      {filter.facets.map(facet => (
        <FilterChip
          copy={copy}
          key={facet}
          label={copy.badges[facet]}
          onRemove={() =>
            onFilterChange({ facets: toggleToolFacetFilter(filter.facets, facet, CONNECTION_TOOL_FACETS) })
          }
        />
      ))}

      {filter.status === 'any' ? null : (
        <>
          {filter.facets.length > 0 ? (
            <span aria-hidden className="conn-chips-divider">
              /
            </span>
          ) : null}
          <span className="conn-chips-label">{copy.toolFilters.status}</span>
          <FilterChip copy={copy} label={statusLabel} onRemove={() => onFilterChange({ status: 'any' })} />
        </>
      )}

      <span aria-hidden className="conn-chips-divider">
        /
      </span>

      <button className="conn-chips-clear" onClick={onClear} type="button">
        {copy.toolFilters.clear}
      </button>
    </div>
  )
}

function FilterChip({ copy, label, onRemove }: { copy: ConnectionsCopy; label: string; onRemove: () => void }) {
  return (
    <button
      aria-label={`${copy.search.clear}: ${label}`}
      className="conn-chip"
      onClick={onRemove}
      type="button"
    >
      <span className="conn-chip-label">{label}</span>
      <Codicon aria-hidden className="conn-chip-remove" name="close" size="0.75rem" />
    </button>
  )
}
