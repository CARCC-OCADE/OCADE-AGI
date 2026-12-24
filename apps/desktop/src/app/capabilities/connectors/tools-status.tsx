import { PanelEmpty } from '@/app/overlays/panel'
import { useI18n } from '@/i18n'

export function ToolsWash({ label, rows = 8 }: { label?: string; rows?: number }) {
  const { t } = useI18n()

  return (
    <div aria-busy className="grid gap-2 px-3.5 py-3" role="status">
      <span className="sr-only">{label ?? t.connectorsPage.tools.loading}</span>
      {Array.from({ length: rows }, (_, index) => (
        <span
          aria-hidden
          className="h-3 rounded-sm bg-(--ui-bg-quaternary)"
          key={index}
          style={{ width: `${68 - (index % 4) * 9}%` }}
        />
      ))}
    </div>
  )
}

export function ToolsStatus({ connectorName, phase }: { connectorName: string; phase: 'needsAuth' | 'off' }) {
  const { t } = useI18n()
  const copy = t.connectorsPage.tools

  return phase === 'needsAuth' ? (
    <PanelEmpty description={copy.needsAuthBody} icon="key" title={copy.needsAuthTitle(connectorName)} />
  ) : (
    <PanelEmpty description={copy.offBody} icon="plug" title={copy.offTitle(connectorName)} />
  )
}
