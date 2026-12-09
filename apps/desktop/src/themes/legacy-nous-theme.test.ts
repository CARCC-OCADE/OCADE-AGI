import { describe, expect, it } from 'vitest'

import { resolveAccentPick } from './accents'
import { DEFAULT_SKIN_NAME, RETIRED_SKINS } from './presets'
import { resolveTheme } from './user-themes'

describe('legacy theme id nous (the Nous Portal skin before the CARCC rename)', () => {
  it('reads a saved nous accent as the default accent, like carcc and theme', () => {
    expect(resolveAccentPick('nous', false)).toEqual({ hex: null, id: null })
    expect(resolveAccentPick('nous', true)).toEqual(resolveAccentPick('carcc', true))
  })

  it('falls back to the default skin instead of crashing on a saved nous skin', () => {
    expect(resolveTheme('nous')).toBeUndefined()
    expect(RETIRED_SKINS.has('nous')).toBe(true)
    expect(DEFAULT_SKIN_NAME).toBe('carcc')
  })
})
