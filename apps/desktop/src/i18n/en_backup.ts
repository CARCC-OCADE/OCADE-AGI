import type { BackupTranslations } from './types_backup'

// Settings ▸ Backup, composed by en.ts as `settings.backup`.
export const enBackup: BackupTranslations = {
  backupCommand: 'Back up this agent',
  backupTitle: 'Back up this agent',
  backupHelp:
    'One file with everything: every profile, settings, memory, skills, schedules, chat history and keys. Keep it private.',
  backup: 'Back up',
  backupRunning: 'Backing up…',
  backupSaved: 'Saved.',
  backupKept: path => `Kept on the agent at ${path}`,
  backupFailed: 'The backup did not finish'
}
