import type { Translations } from './types'

export const enSharedMetrics: Translations['sharedMetrics'] = {
  consentTitle: 'Share usage stats?',
  dialogTitle: 'Usage stats',
  consentBody:
    'OCADE can count how you use it: session length, which models and tools run, and when something fails. It never records your messages, files, paths or error text.',
  whatIsCollected: 'What is counted',
  collectedActivity: 'Sessions: length, outcome, error type, active time per day',
  collectedModels: 'Models: which ones, token totals',
  collectedNames: 'Features: built-in tools, commands, app areas and settings used or turned off',
  collectedMilestones: 'Setup: which steps finished, provider connections, how many skills, plugins and jobs',
  collectedReliability: 'App health: crashes, startup and reply speed, updates, messaging connections',
  collectedUsage: 'Agent quality: missed edits, broken tool calls, stuck loops, cost per task',
  collectedMachine: 'Machine: OS, RAM range, GPU type, OCADE version, local model use',
  sending:
    'If you share, OCADE sends stats once a day to the endpoint you configure with a random ID for this profile. Apart from a one-time note that OCADE was installed, stats from before you opt in are never sent. Change this anytime in Settings.',
  readDocs: 'Read the full details',
  share: 'Share usage stats',
  off: 'No thanks',
  saveFailed: 'Couldn’t save your choice',
  sendLabel: 'Share usage stats',
  sendDesc:
    'Counts only, sent once a day with a random ID for this profile. Never your messages, files, paths or error text.',
  unavailable: 'Update the OCADE backend to change this setting.',
  stripBody: 'Counts only. Never your messages or files.',
  stripReaskBody: 'Asking once more: an earlier version could save “No thanks” before you saw this.',
  stripChoices: { share: 'Share usage stats', off: 'No thanks' },
  stripDetails: 'Details'
}
