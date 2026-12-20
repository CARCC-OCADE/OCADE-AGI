import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

// Warning text is the one status ink both shells share: classic `--ui-warning` (styles.css) and the
// portal's `--portal-status-warning` (color.css, reached through bridge.css). Each must clear WCAG AA
// (4.5:1) on every panel its mode paints. The shipped stylesheets are read as text, as the other
// token tests do; the surfaces are the panel values the stylesheets ship for each mode.

const AA = 4.5
const tokenDir = dirname(fileURLToPath(import.meta.url))
const readCss = (path: string) => readFileSync(join(tokenDir, path), 'utf8')
const classic = readCss('../../../styles.css')
const raw = readCss('raw.css')
const color = readCss('color.css')

function luminance(hex: string) {
  const short = hex.replace('#', '')
  const value = short.length === 3 ? [...short].map(c => c + c).join('') : short
  const [r, g, b] = [0, 2, 4].map(i => parseInt(value.slice(i, i + 2), 16) / 255)
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

  return 0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!)
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)

  return (hi! + 0.05) / (lo! + 0.05)
}

/** The literal a `--portal-raw-*` primitive names in raw.css. */
function primitive(name: string) {
  const match = new RegExp(`${name}:\\s*(#[0-9a-f]{3,6})\\s*;`, 'i').exec(raw)

  if (!match) {
    throw new Error(`raw.css has no literal for ${name}`)
  }

  return match[1]!.toLowerCase()
}

/** The value a `--portal-status-warning` declaration names, resolved through raw.css. */
function portalWarning(block: RegExp) {
  const declared = block.exec(color)?.[1]

  if (!declared) {
    throw new Error('color.css declares no --portal-status-warning in that mode')
  }

  return primitive(declared)
}

const classicValues = [...classic.matchAll(/--ui-warning:\s*(#[0-9a-f]{6})\s*;/gi)].map(m => m[1]!.toLowerCase())

describe('warning ink contrast', () => {
  it('the classic shell declares a light and a dark --ui-warning', () => {
    expect(classicValues).toHaveLength(2)
  })

  it.each([
    ['light', '#ffffff'],
    ['light', '#f8faff'],
    ['light', '#f3f3f3'],
    ['light', '#fcfcfc'],
    ['light', '#fff4e0']
  ])('classic --ui-warning clears AA on a %s panel %s', (_mode, surface) => {
    expect(contrast(classicValues[0]!, surface)).toBeGreaterThanOrEqual(AA)
  })

  it.each([['#0d0d0e'], ['#161618'], ['#0a0a0b']])(
    'classic dark --ui-warning clears AA on the dark panel %s',
    surface => {
      expect(contrast(classicValues[1]!, surface)).toBeGreaterThanOrEqual(AA)
    }
  )

  it('the portal light status warning clears AA on the light page and white panels', () => {
    const ink = portalWarning(
      /:root\[data-shell='portal'\]:not\(\.dark\)[\s\S]*?--portal-status-warning:\s*var\((--portal-raw-[\w-]+)\)/
    )

    for (const surface of ['#ffffff', '#f2f2f2', '#f8faff']) {
      expect(contrast(ink, surface)).toBeGreaterThanOrEqual(AA)
    }
  })

  it('the portal dark status warning clears AA on the dark stage', () => {
    const ink = portalWarning(
      /:root\[data-shell='portal'\][^{]*\{[\s\S]*?--portal-status-warning:\s*var\((--portal-raw-[\w-]+)\)/
    )

    expect(contrast(ink, primitive('--portal-raw-black'))).toBeGreaterThanOrEqual(AA)
    expect(contrast(ink, '#0e0e23')).toBeGreaterThanOrEqual(AA)
  })

  it('the bridge maps classic --ui-warning onto the portal status token', () => {
    expect(readCss('bridge.css')).toMatch(/--ui-warning:\s*var\(--portal-status-warning\)/)
  })
})
