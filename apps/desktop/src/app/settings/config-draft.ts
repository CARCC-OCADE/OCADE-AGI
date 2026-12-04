import { createContext, type RefObject } from 'react'

import type { ProfileScope } from '@/ocade'
import type { OcadeConfigRecord } from '@/types/ocade'

export interface ConfigSettingsDraft {
  config: OcadeConfigRecord
  baseline: OcadeConfigRecord
  writeScope: ProfileScope | undefined
  version: number
  savedVersion: number
  queue: Promise<void>
}

/** The owner route retains one editor draft when its presentation changes. */
export const ConfigSettingsDraftContext = createContext<RefObject<ConfigSettingsDraft | null> | null>(null)
