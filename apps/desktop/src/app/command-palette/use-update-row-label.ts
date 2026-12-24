import { useStore } from '@nanostores/react'
import { useMemo } from 'react'

import { useI18n } from '@/i18n'
import { rollbackSentence } from '@/lib/update-copy'
import { resolveVersionStatus } from '@/lib/version-status'
import { $connection } from '@/store/session'
import { $backendUpdateApply, $backendUpdateStatus, $desktopVersion, $updateApply, $updateStatus, updateTargetFor } from '@/store/updates'

/**
 * The palette's Update row label: the same install the statusbar names, same
 * target selection, same resolver. Reduced to the label string: an in-flight
 * apply rewrites these stores on every progress line, and only a changed
 * string should rebuild the palette's groups.
 */
export function useUpdateRowLabel(): string {
  const { t } = useI18n()
  const connection = useStore($connection)
  const desktopVersion = useStore($desktopVersion)
  const clientStatus = useStore($updateStatus)
  const clientApply = useStore($updateApply)
  const backendStatus = useStore($backendUpdateStatus)
  const backendApply = useStore($backendUpdateApply)
  const backend = updateTargetFor(connection) === 'backend'

  return useMemo(() => {
    const apply = backend ? backendApply : clientApply
    const status = backend ? backendStatus : clientStatus

    return resolveVersionStatus({
      applying: apply.applying || apply.stage === 'restart',
      behind: status?.behind ?? 0,
      channel: status?.channel === 'stable' ? 'stable' : 'main',
      copy: t.shell.statusbar,
      latestTag: status?.latestTag,
      remote: backend,
      rollback: rollbackSentence(status, t.settings.about.channel.rollbackBody),
      restarting: apply.stage === 'restart',
      sha: status?.currentSha?.slice(0, 7) ?? null,
      target: backend ? 'backend' : 'client',
      updateAvailable: status?.updateAvailable,
      version: backend ? status?.currentVersion : desktopVersion?.appVersion
    }).label
  }, [backend, backendApply, backendStatus, clientApply, clientStatus, desktopVersion?.appVersion, t])
}
