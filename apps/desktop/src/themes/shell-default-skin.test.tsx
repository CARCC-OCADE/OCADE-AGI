import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'

import { $shellChoice } from '@/store/shell-variant'

import { type ThemeContextValue, ThemeProvider, useTheme } from './context'

const SKIN_KEY = 'ocade-desktop-theme-v2'

let seen: ThemeContextValue | null = null

function Probe() {
  seen = useTheme()

  return null
}

const mount = () =>
  render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>
  )

beforeEach(() => {
  window.localStorage.clear()
  $shellChoice.set(null)
})

afterEach(() => {
  cleanup()
  $shellChoice.set(null)
  seen = null
})

it('paints the redesign in its own palette until the user picks a skin, without saving one', () => {
  mount()
  expect(seen?.themeName).toBe('portal')
  expect(seen?.defaultThemeName).toBe('portal')

  act(() => $shellChoice.set(false))
  expect(seen?.themeName).toBe('carcc')
  expect(seen?.defaultThemeName).toBe('carcc')

  act(() => $shellChoice.set(true))
  expect(seen?.themeName).toBe('portal')
  expect(window.localStorage.getItem(SKIN_KEY)).toBeNull()
})

it('keeps an explicit pick in both shells', () => {
  mount()
  act(() => seen?.setTheme('everforest'))
  expect(seen?.themeName).toBe('everforest')

  act(() => $shellChoice.set(false))
  expect(seen?.themeName).toBe('everforest')
  expect(seen?.defaultThemeName).toBe('carcc')
})

it("lists exactly main's skins, in main's order, in classic and adds Portal only in the redesign", () => {
  mount()
  expect(seen?.availableThemes[0]?.name).toBe('portal')

  act(() => $shellChoice.set(false))
  expect(seen?.availableThemes.map(theme => theme.name)).toEqual([
    'carcc',
    'github',
    'catppuccin',
    'everforest',
    'solarized',
    'carcc-alt',
    'classic',
    'midnight',
    'ember',
    'mono',
    'noir',
    'slate',
    'cyberpunk'
  ])
})

it('paints a Portal pick as the classic default in classic and restores it with the redesign', () => {
  mount()
  act(() => seen?.setTheme('portal'))
  const stored = window.localStorage.getItem(SKIN_KEY)

  act(() => $shellChoice.set(false))
  expect(seen?.themeName).toBe('carcc')
  expect(window.localStorage.getItem(SKIN_KEY)).toBe(stored)

  act(() => $shellChoice.set(true))
  expect(seen?.themeName).toBe('portal')
})

it('refuses the Portal skin as an explicit classic pick', () => {
  $shellChoice.set(false)
  mount()
  act(() => seen?.setTheme('portal'))
  expect(seen?.themeName).toBe('carcc')
})
