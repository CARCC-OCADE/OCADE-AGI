// Settings ▸ Backup; `Translations.settings.backup`.
export interface BackupTranslations {
  /** ⌘K row that opens this page. */
  backupCommand: string
  backupTitle: string
  backupHelp: string
  backup: string
  backupRunning: string
  backupSaved: string
  backupKept: (path: string) => string
  backupFailed: string
}
