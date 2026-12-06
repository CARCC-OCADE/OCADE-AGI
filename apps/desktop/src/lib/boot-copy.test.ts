// @vitest-environment jsdom
import { atom } from 'nanostores'
import { afterEach, describe, expect, it } from 'vitest'

import { BUNDLED_LOCALES, TRANSLATIONS } from '@/i18n'
import { resetAppLocaleRegistry } from '@/i18n/registry'
import { setRuntimeI18nLocale } from '@/i18n/runtime'
import { providePortalPresentation } from '@/store/shell-presentation'

import { bootReadyCopy, bootStepCopy } from './boot-copy'

interface HostGlobals {
  __OCADE_AUTH_REQUIRED__?: boolean
  __OCADE_UI_SURFACE__?: string
  ocadeDesktop?: unknown
}

const win = window as unknown as HostGlobals

function reset() {
  document.documentElement.removeAttribute('data-ocade-desktop-host')
  delete win.__OCADE_AUTH_REQUIRED__
  delete win.__OCADE_UI_SURFACE__
  delete win.ocadeDesktop
  providePortalPresentation(atom(false))
  resetAppLocaleRegistry()
  setRuntimeI18nLocale('en')
}

afterEach(reset)

describe('boot copy by host', () => {
  it('drops the Desktop wording in a browser tab (the Webapp)', () => {
    document.documentElement.dataset.ocadeDesktopHost = 'browser'

    expect(bootStepCopy('startingOcadeDesktop')).toBe('Starting OCADE…')
    expect(bootStepCopy('startingDesktopConnection')).toBe('Starting connection')
    expect(bootReadyCopy()).toBe('OCADE is ready')
  })

  it('drops it before the bridge writes the marker, from the serving globals', () => {
    win.__OCADE_UI_SURFACE__ = 'webapp'

    expect(bootStepCopy('startingOcadeDesktop')).toBe('Starting OCADE…')
    expect(bootReadyCopy()).toBe('OCADE is ready')
  })

  it('keeps the shipped Desktop wording in native Electron', () => {
    expect(bootStepCopy('startingOcadeDesktop')).toBe('Starting OCADE Desktop…')
    expect(bootStepCopy('startingDesktopConnection')).toBe('Starting desktop connection')
    expect(bootReadyCopy()).toBe('OCADE Desktop is ready')
  })

  it('keeps the Desktop wording under the Electron preload despite a stale Webapp global', () => {
    win.ocadeDesktop = {}
    win.__OCADE_UI_SURFACE__ = 'webapp'

    expect(bootStepCopy('startingOcadeDesktop')).toBe('Starting OCADE Desktop…')
    expect(bootReadyCopy()).toBe('OCADE Desktop is ready')
  })

  it('follows the host marker written after module import', () => {
    expect(bootStepCopy('startingOcadeDesktop')).toBe('Starting OCADE Desktop…')
    document.documentElement.dataset.ocadeDesktopHost = 'browser'
    expect(bootStepCopy('startingOcadeDesktop')).toBe('Starting OCADE…')
  })
})

describe('boot.webapp locale coverage', () => {
  // Every bundled catalog carries a Webapp boot copy that actually drops the Desktop wording, so
  // no locale silently falls back to its classic string on the browser host.
  it.each(BUNDLED_LOCALES)('%s localizes the Webapp boot copy', locale => {
    const boot = TRANSLATIONS[locale].boot

    expect(boot.webapp.ready).not.toBe(boot.ready)
    expect(boot.webapp.steps.startingOcade).not.toBe(boot.steps.startingOcadeDesktop)
    expect(boot.webapp.steps.startingConnection).not.toBe(boot.steps.startingDesktopConnection)
  })
})
