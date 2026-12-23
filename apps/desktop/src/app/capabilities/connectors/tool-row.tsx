import { DisclosureCaret } from '@/components/ui/disclosure-caret'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'

import { describesNothingNew } from './derive-tools'
import type { ToolRowModel } from './types'

export const TOOL_ROW_HEIGHT = 30

export interface ToolRowProps {
  expanded: boolean
  on: boolean
  onExpand: () => void
  onToggle: () => void
  preview?: boolean
  readOnly?: boolean
  tool: ToolRowModel
}

export function ToolRow({ expanded, on, onExpand, onToggle, preview = false, readOnly = false, tool }: ToolRowProps) {
  const { t } = useI18n()
  const copy = t.connectorsPage.tools
  const expandable = !describesNothingNew(tool)
  const name = <span className="min-w-0 truncate text-xs font-medium text-(--ui-text-primary)">{tool.name}</span>

  return (
    <div
      className={cn('grid', expanded && 'bg-(--ui-row-open-background)')}
      data-slot="tool-row"
      data-tool={tool.slug}
    >
      <div className="flex items-center gap-2.5 px-3.5" style={{ height: TOOL_ROW_HEIGHT }}>
        <span className="flex w-7 shrink-0 items-center">
          {preview ? null : (
            <Switch
              aria-label={on ? copy.turnToolOff(tool.name) : copy.turnToolOn(tool.name)}
              checked={on}
              disabled={readOnly}
              onCheckedChange={onToggle}
              size="xs"
            />
          )}
        </span>

        {expandable ? (
          <button
            aria-expanded={expanded}
            className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 text-left focus-visible:outline-hidden focus-visible:ring-[0.1875rem] focus-visible:ring-ring/50"
            onClick={onExpand}
            type="button"
          >
            {name}
            <DisclosureCaret className="text-(--ui-text-quaternary)" open={expanded} />
            <span className="sr-only">{expanded ? copy.hideDetails(tool.name) : copy.showDetails(tool.name)}</span>
          </button>
        ) : (
          <div className="grid min-w-0 flex-1 items-center">{name}</div>
        )}
      </div>

      {expanded ? (
        <p className="max-w-[60ch] pr-3.5 pb-2.5 pl-[3.625rem] text-[0.7rem] leading-relaxed text-(--ui-text-secondary)">
          {tool.description}
        </p>
      ) : null}
    </div>
  )
}
