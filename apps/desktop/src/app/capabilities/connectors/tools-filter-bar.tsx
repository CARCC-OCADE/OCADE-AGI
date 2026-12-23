import { Button } from '@/components/ui/button'
import { SearchField } from '@/components/ui/search-field'
import { useI18n } from '@/i18n'

/** A list this short is read at a glance, so it offers no search. */
const TINY_CONNECTOR_MAX = 8

export interface ToolsFilterBarProps {
  onQueryChange: (query: string) => void
  onShowSummary: () => void
  query: string
  total: number
}

export function ToolsFilterBar({ onQueryChange, onShowSummary, query, total }: ToolsFilterBarProps) {
  const { t } = useI18n()
  const copy = t.connectorsPage.tools

  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-(--ui-stroke-tertiary) bg-(--ui-bg-chrome) px-3.5 py-2">
      <span className="shrink-0 text-xs font-medium text-(--ui-text-primary)">{copy.title}</span>
      <span className="shrink-0 tabular-nums text-[0.7rem] text-(--ui-text-tertiary)">{total}</span>

      <Button className="shrink-0" onClick={onShowSummary} size="xs" variant="text">
        {copy.showSummary}
      </Button>

      {total <= TINY_CONNECTOR_MAX ? null : (
        <SearchField
          containerClassName="min-w-0 flex-1"
          onChange={onQueryChange}
          placeholder={copy.searchCountPlaceholder(total)}
          value={query}
        />
      )}
    </div>
  )
}
