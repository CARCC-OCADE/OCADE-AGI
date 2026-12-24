import type { Translations } from '@/i18n'
import { Archive, type IconComponent } from '@/lib/icons'

export const BACKUP_SETTINGS_HREF = '/settings?tab=backup'

export interface BackupPaletteEntry {
  icon: IconComponent
  id: string
  keywords: string[]
  label: string
}

/** The ⌘K row that opens Settings ▸ Backup. */
export function backupPaletteEntries(t: Translations): BackupPaletteEntry[] {
  const copy = t.settings.backup

  return [
    {
      icon: Archive,
      id: 'backup-agent',
      keywords: ['backup', 'export', 'archive', 'save', 'download', 'settings'],
      label: copy.backupCommand
    }
  ]
}
