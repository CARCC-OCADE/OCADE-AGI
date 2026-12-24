import { queryClient } from '@/lib/query-client'
import { readJson, writeJson } from '@/lib/storage'
import { type ProfileScope, profileScopeKey } from '@/ocade'

import type { LocalServerInput } from '../types'

import { CONNECTORS_QUERY_ROOT } from './keys'

export type PersistedRead = 'list' | 'servers'

const STORAGE_PREFIX = 'ocade.connectors.v5.'

const PERSIST_MAX_BYTES = 256 * 1024

interface PersistedEntry {
  at: number
  data: unknown
}

type PersistedValue = PersistedEntry['data']

type PersistedBlob = Partial<Record<PersistedRead, PersistedEntry>>

const keyFor = (scopeKey: string) => `${STORAGE_PREFIX}${scopeKey}`

function size(value: PersistedEntry): number {
  try {
    return JSON.stringify(value)?.length ?? 0
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

function readBlob(scopeKey: string): PersistedBlob {
  const blob = readJson<PersistedBlob>(keyFor(scopeKey))

  return blob instanceof Object && !Array.isArray(blob) ? blob : {}
}

export interface QuerySeed<T> {
  initialData?: T
  initialDataUpdatedAt?: number
}

export function seedOptions<T>(scope: ProfileScope, read: PersistedRead): QuerySeed<T> {
  const entry = readBlob(profileScopeKey(scope))[read]

  if (!entry || !Number.isFinite(entry.at) || entry.data === undefined || entry.data === null) {
    return {}
  }

  // SAFETY: the caller names the read whose answer it stored, so the entry holds that read's own result.
  return { initialData: entry.data as T, initialDataUpdatedAt: entry.at }
}

function store(scopeKey: string, read: PersistedRead, entry: PersistedEntry): void {
  if (size(entry) <= PERSIST_MAX_BYTES) {
    writeJson(keyFor(scopeKey), { ...readBlob(scopeKey), [read]: entry })
  }
}

/** The profile scope of a connector-list query key, null for any other query. */
function listScopeOf(queryKey: readonly unknown[]): null | string {
  const [root, scopeKey, read] = queryKey

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- SAFETY: a react-query key is typed `readonly unknown[]`; this line is the one boundary that parses it.
  return root === CONNECTORS_QUERY_ROOT && read === 'list' && typeof scopeKey === 'string' ? scopeKey : null
}

const WRITE_DELAY_MS = 500

export function startConnectorPersistence(): () => void {
  const pending = new Map<string, PersistedEntry>()
  const written = new Map<string, number>()
  let timer: ReturnType<typeof setTimeout> | null = null

  const flush = () => {
    timer = null

    for (const [scopeKey, entry] of pending) {
      store(scopeKey, 'list', entry)
      written.set(scopeKey, entry.at)
    }

    pending.clear()
  }

  const stopCache = queryClient.getQueryCache().subscribe(event => {
    if (event.type !== 'updated' || event.action.type !== 'success') {
      return
    }

    const scopeKey = listScopeOf(event.query.queryKey)
    const { data, dataUpdatedAt } = event.query.state

    if (scopeKey === null || data === undefined || written.get(scopeKey) === dataUpdatedAt) {
      return
    }

    pending.set(scopeKey, { at: dataUpdatedAt, data })
    timer ??= setTimeout(flush, WRITE_DELAY_MS)
  })

  return () => {
    stopCache()

    if (timer !== null) {
      clearTimeout(timer)
      flush()
    }
  }
}

interface ServerSeed {
  enabled: boolean
  name: string
}

function isSeed(value: PersistedValue): value is ServerSeed {
  if (value === null || !(value instanceof Object)) {
    return false
  }

  // SAFETY: an object here; the two field checks below are what make it a ServerSeed.
  const seed = value as Partial<ServerSeed>

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- SAFETY: `seed` is a value read back from localStorage; this line is where it becomes a ServerSeed.
  return typeof seed.name === 'string' && typeof seed.enabled === 'boolean'
}

export function storeLocalServers(scope: ProfileScope, servers: readonly LocalServerInput[]): void {
  const seeds: ServerSeed[] = servers.map(({ enabled, name }) => ({ enabled, name }))

  store(profileScopeKey(scope), 'servers', { at: Date.now(), data: seeds })
}

export function seedLocalServers(scope: ProfileScope): LocalServerInput[] {
  const { initialData } = seedOptions<unknown>(scope, 'servers')

  if (!Array.isArray(initialData)) {
    return []
  }

  return initialData.filter(isSeed).map(seed => ({ ...seed, status: 'unknown', target: '' }))
}
