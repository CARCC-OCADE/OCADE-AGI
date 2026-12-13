import { describe, expect, test } from 'vitest'

import {
  DEFAULT_ONLINE_MODEL,
  exhaustedProviders,
  isAllowedOnlineModel,
  ONLINE_MODEL_CATALOG,
  ONLINE_MODEL_REGISTRY_VERSION,
  orderOnlineCandidates,
  parseOnlineModelRegistry,
  resolveOnlineModels,
} from '../supabase/functions/ocade-intelligence/online-models'

function entry(overrides: Record<string, unknown> = {}) {
  return {
    id: 'gemini-test-flash',
    provider: 'google',
    status: 'stable',
    checkedAt: '2026-12-13',
    capabilities: { vision: true, tools: true },
    priority: 10,
    dailyRequestQuota: null,
    keySlot: 'secondary',
    enabled: true,
    ...overrides,
  }
}

function registry(models: unknown[] = [entry()]) {
  return { version: ONLINE_MODEL_REGISTRY_VERSION, models }
}

describe('pinned default', () => {
  test('the default is the verified Gemini 3.5 Flash-Lite code and is allowed by the handler guard', () => {
    expect(DEFAULT_ONLINE_MODEL).toBe('gemini-3.5-flash-lite')
    expect(isAllowedOnlineModel(DEFAULT_ONLINE_MODEL)).toBe(true)
    expect(isAllowedOnlineModel('gemini-not-pinned')).toBe(false)
  })

  test('the pinned default is vision-capable and routable without a registry', () => {
    const resolved = resolveOnlineModels(undefined)
    expect(resolved.source).toBe('pinned')
    expect(resolved.errors).toEqual([])
    const candidates = orderOnlineCandidates(resolved.models, { vision: true, tools: true })
    expect(candidates.map(model => model.id)).toEqual([ONLINE_MODEL_CATALOG[0].id])
  })
})

describe('registry validation', () => {
  test('a well-formed document parses into records', () => {
    const result = parseOnlineModelRegistry(registry())
    expect(result.ok).toBe(true)

    if (result.ok) {
      expect(result.models[0]).toMatchObject({ id: 'gemini-test-flash', keySlot: 'secondary', priority: 10 })
    }
  })

  test.each([
    ['wrong version', { version: 2, models: [entry()] }],
    ['no models array', { version: 1 }],
    ['empty models', registry([])],
    ['unknown field', registry([entry({ endpoint: 'https://example.invalid' })])],
    ['env var name instead of slot', registry([entry({ keySlot: 'GEMINI_API_KEY_PRIMARY' })])],
    ['out-of-range priority', registry([entry({ priority: 1001 })])],
    ['fractional priority', registry([entry({ priority: 1.5 })])],
    ['zero quota', registry([entry({ dailyRequestQuota: 0 })])],
    ['non-boolean capability', registry([entry({ capabilities: { vision: 'yes', tools: true } })])],
    ['extra capability', registry([entry({ capabilities: { vision: true, tools: true, audio: true } })])],
    ['deprecated status is not routable input', registry([entry({ status: 'deprecated' })])],
    ['bad id', registry([entry({ id: 'Gemini Flash' })])],
    ['bad date', registry([entry({ checkedAt: '13/12/2026' })])],
  ])('rejects %s', (_label, raw) => {
    const result = parseOnlineModelRegistry(raw)
    expect(result.ok).toBe(false)
  })

  test('duplicate ids are rejected', () => {
    const result = parseOnlineModelRegistry(registry([entry(), entry({ priority: 1 })]))
    expect(result).toMatchObject({ ok: false })
  })

  test('a credential-shaped value is refused and never echoed in an error', () => {
    const secret = 'AIzaSyFAKEFIXTUREKEY1234567890abcdefgh'
    const result = parseOnlineModelRegistry(registry([entry({ id: secret })]))
    expect(result.ok).toBe(false)

    if (!result.ok) {
      expect(result.errors.join('\n')).not.toContain(secret)
    }
  })

  test('an unknown field whose NAME is a pasted credential is not echoed', () => {
    const name = 'sk-fixturefixturefixture123'
    const result = parseOnlineModelRegistry(registry([entry({ [name]: 'x' })]))
    expect(result.ok).toBe(false)

    if (!result.ok) {
      expect(result.errors.join('\n')).not.toContain(name)
    }
  })
})

describe('resolution falls back to the pin', () => {
  test('a valid registry replaces the pin', () => {
    const resolved = resolveOnlineModels(registry())
    expect(resolved.source).toBe('registry')
    expect(resolved.models.map(model => model.id)).toEqual(['gemini-test-flash'])
  })

  test('an invalid registry keeps the pin and reports why, without values', () => {
    const resolved = resolveOnlineModels(registry([entry({ priority: -1 })]))
    expect(resolved.source).toBe('pinned')
    expect(resolved.errors.length).toBeGreaterThan(0)
    expect(resolved.models[0].id).toBe(DEFAULT_ONLINE_MODEL)
  })
})

describe('candidate ordering', () => {
  const models = parseOnlineModelRegistry(registry([
    entry({ id: 'b-vision', priority: 5 }),
    entry({ id: 'a-vision', priority: 5 }),
    entry({ id: 'text-only', priority: 1, capabilities: { vision: false, tools: true } }),
    entry({ id: 'off', priority: 0, enabled: false }),
    entry({ id: 'other-provider', provider: 'other-vendor', priority: 9 }),
  ]))

  test('capability filter, priority, then id; disabled models never route', () => {
    if (!models.ok) {throw new Error('fixture must parse')}
    const ids = orderOnlineCandidates(models.models, { vision: true }).map(model => model.id)
    expect(ids).toEqual(['a-vision', 'b-vision', 'other-provider'])
  })

  test('an exhausted provider drops all its models; failover goes to the next provider only', () => {
    if (!models.ok) {throw new Error('fixture must parse')}
    const ids = orderOnlineCandidates(models.models, { vision: true }, new Set(['google'])).map(model => model.id)
    expect(ids).toEqual(['other-provider'])
  })

  test('the caller is told nothing when no candidate meets the need', () => {
    if (!models.ok) {throw new Error('fixture must parse')}
    expect(orderOnlineCandidates(models.models, { tools: true }, new Set(['google', 'other-vendor']))).toEqual([])
  })
})

describe('usage counter', () => {
  test('a provider is exhausted once its daily quota is spent, and the other provider keeps routing', () => {
    const models = parseOnlineModelRegistry(registry([
      entry({ dailyRequestQuota: 5 }),
      entry({ id: 'other-flash', provider: 'other-vendor', dailyRequestQuota: 5 }),
    ]))
    if (!models.ok) {throw new Error('fixture must parse')}

    expect([...exhaustedProviders(models.models, { google: 5, 'other-vendor': 4 })]).toEqual(['google'])
    expect([...exhaustedProviders(models.models, {})]).toEqual([])
  })
})
