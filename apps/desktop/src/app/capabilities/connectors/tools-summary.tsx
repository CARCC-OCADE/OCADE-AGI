import { useCallback, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'

import { switchStateOf } from './derive-tools'

const OPENED = new Set<string>()

export function openToolsList(listKey: string): void {
  OPENED.add(listKey)
}

export function resetOpenedTools(): void {
  OPENED.clear()
}

export function useShowAllTools(key: string, forced: boolean) {
  const [choice, setChoice] = useState<null | { key: string; open: boolean }>(null)

  const show = useCallback(() => {
    OPENED.add(key)
    setChoice({ key, open: true })
  }, [key])

  const hide = useCallback(() => {
    OPENED.delete(key)
    setChoice({ key, open: false })
  }, [key])

  const chosen = choice?.key === key ? choice.open : null

  return { hide, open: forced || (chosen ?? OPENED.has(key)), show }
}

export interface ToolsSummaryProps {
  connectorName: string
  on: number
  onShowAll: () => void
  onToggleAll: (on: boolean) => void
  preview: boolean
  readOnly: boolean
  title?: string
  total: number
}

export function ToolsSummary({
  connectorName,
  on,
  onShowAll,
  onToggleAll,
  preview,
  readOnly,
  title,
  total
}: ToolsSummaryProps) {
  const { t } = useI18n()
  const copy = t.connectorsPage.tools
  const switchState = switchStateOf(on, total)
  const stateLabel = { mixed: copy.summarySomeOn(on, total), off: copy.summaryOff, on: copy.summaryAllOn }[switchState]

  return (
    <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-3.5 py-3" data-slot="tools-summary">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="min-w-0 truncate text-xs font-medium text-(--ui-text-primary)">
          {title ?? (preview ? copy.summaryPreviewTitle(connectorName) : copy.summaryTitle(connectorName))}
        </h3>
        <span className="shrink-0 tabular-nums text-[0.7rem] text-(--ui-text-tertiary)">
          {copy.summaryCount(total)}
        </span>
      </div>

      {total === 0 ? null : (
        <div className="flex items-center gap-3 py-2">
          <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-medium text-(--ui-text-primary)">
            {copy.summaryAllTools}
          </span>

          {preview ? null : (
            <>
              <span className="w-24 shrink-0 text-right text-[0.7rem] text-(--ui-text-tertiary)">{stateLabel}</span>
              <Switch
                aria-label={copy.allToolsSwitch}
                checked={switchState !== 'off'}
                disabled={readOnly}
                onCheckedChange={onToggleAll}
                size="xs"
              />
            </>
          )}
        </div>
      )}

      <div className="flex items-center gap-3">
        <Button onClick={onShowAll} size="inline" variant="textStrong">
          {copy.showAllTools(total)}
        </Button>
      </div>
    </div>
  )
}
