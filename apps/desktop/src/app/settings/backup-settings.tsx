import { useStore } from '@nanostores/react'
import { useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import type { BackupTranslations } from '@/i18n/types_backup'
import { backup, type BackupEndpoint } from '@/lib/agent-backup'
import { Archive } from '@/lib/icons'
import { $activeConnectionId } from '@/store/connections'
import { notifyError } from '@/store/notifications'
import { $settingsScopeProfile } from '@/store/settings-scope'

import { SettingsContent, SettingsSection } from './primitives'

type Copy = BackupTranslations

/** `ocade backup` of the whole Ocade home, saved to a file the user picks. */
function BackupCard({ copy, owner }: { copy: Copy; owner: BackupEndpoint }) {
  const [busy, setBusy] = useState(false)
  const [lastLine, setLastLine] = useState('')
  const [result, setResult] = useState<{ archive: string; saved: boolean } | null>(null)

  const run = async () => {
    setBusy(true)
    setResult(null)

    try {
      setResult(await backup(owner, setLastLine))
    } catch (error) {
      notifyError(error, copy.backupFailed)
    } finally {
      setBusy(false)
      setLastLine('')
    }
  }

  return (
    <SettingsSection icon={Archive} title={copy.backupTitle}>
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">{copy.backupHelp}</p>
        <Button disabled={busy} onClick={() => void run()} variant="secondary">
          {busy ? copy.backupRunning : copy.backup}
        </Button>
      </div>
      {busy && lastLine && <p className="mt-2 truncate font-mono text-xs text-muted-foreground">{lastLine}</p>}
      {result && (
        <p className="mt-2 text-xs text-muted-foreground">
          {result.saved ? copy.backupSaved : copy.backupKept(result.archive)}
        </p>
      )}
    </SettingsSection>
  )
}

/**
 * Settings ▸ Backup. Acts on the profile Settings is editing on the active connection; the mount
 * site keys it by that owner, so a scope switch remounts it and a flow never splits.
 */
export function BackupSettings() {
  const { t } = useI18n()
  const profile = useStore($settingsScopeProfile)
  const connectionId = useStore($activeConnectionId)
  const owner = useMemo(() => ({ connectionId, profile }), [connectionId, profile])

  return (
    <SettingsContent>
      <BackupCard copy={t.settings.backup} owner={owner} />
    </SettingsContent>
  )
}
