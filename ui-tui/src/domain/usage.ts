import type { Usage } from '@ocade/shared/gateway-events'

export {
  mergeUsage,
  promptCacheLive,
  promptCacheTimeLeft,
  promptCacheWidestTimeLeft,
  usageFromTick
} from '@ocade/shared/usage-tick'

export const ZERO: Usage = { calls: 0, input: 0, output: 0, total: 0 }
