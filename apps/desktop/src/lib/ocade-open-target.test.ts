import { describe, expect, it } from 'vitest'

import {
  normalizeOcadeOpenString,
  pathFromOcadeDeepLink,
  pathFromOpenDeepLink,
  resolveOcadeOpenPath
} from './ocade-open-target'

describe('normalizeOcadeOpenString', () => {
  it('accepts hash-router paths and strips a leading hash', () => {
    expect(normalizeOcadeOpenString('/index-network/intent/1')).toBe('/index-network/intent/1')
    expect(normalizeOcadeOpenString('#/index-network/intent/1')).toBe('/index-network/intent/1')
  })

  it('maps plugin-scoped ocade:// deep links to the same path', () => {
    expect(normalizeOcadeOpenString('ocade://index-network/intent/1')).toBe('/index-network/intent/1')
    expect(normalizeOcadeOpenString('ocade://index-network/intent/1?focus=true')).toBe(
      '/index-network/intent/1?focus=true'
    )
  })

  it('maps ocade://open/… deep links by stripping the open host', () => {
    expect(normalizeOcadeOpenString('ocade://open/index-network/intent/1')).toBe('/index-network/intent/1')
    expect(normalizeOcadeOpenString('ocade://open/settings/plugins')).toBe('/settings/plugins')
  })

  it('rejects reserved ocade kinds and unsafe paths', () => {
    expect(normalizeOcadeOpenString('ocade://blueprint/morning-brief')).toBeNull()
    expect(normalizeOcadeOpenString('ocade://plugin/install')).toBeNull()
    expect(normalizeOcadeOpenString('https://example.com/x')).toBeNull()
    expect(normalizeOcadeOpenString('/../etc/passwd')).toBeNull()
    expect(normalizeOcadeOpenString('index-network')).toBeNull()
  })
})

describe('resolveOcadeOpenPath', () => {
  it('merges structured path + params', () => {
    expect(resolveOcadeOpenPath({ path: '/index-network/intent/1', params: { focus: 'true' } })).toBe(
      '/index-network/intent/1?focus=true'
    )
  })

  it('resolves href the same as a bare string', () => {
    expect(resolveOcadeOpenPath({ href: 'ocade://index-network/intent/1' })).toBe('/index-network/intent/1')
  })
})

describe('pathFromOcadeDeepLink', () => {
  it('builds the navigate path from a plugin-scoped deep-link payload', () => {
    expect(pathFromOcadeDeepLink('index-network', 'intent/1')).toBe('/index-network/intent/1')
  })

  it('builds the navigate path from ocade://open/… payloads', () => {
    expect(pathFromOpenDeepLink('index-network/intent/1')).toBe('/index-network/intent/1')
    expect(pathFromOcadeDeepLink('open', 'agent/42')).toBe('/agent/42')
  })

  it('ignores reserved kinds', () => {
    expect(pathFromOcadeDeepLink('blueprint', 'morning-brief')).toBeNull()
    expect(pathFromOcadeDeepLink('plugin', 'install')).toBeNull()
  })
})
