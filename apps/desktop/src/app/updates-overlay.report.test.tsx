import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { I18nProvider } from '@/i18n/context'
import { en } from '@/i18n/en'
import {
  $backendUpdateApply,
  $updateOverlayOpen,
  $updateOverlayTarget,
  resetUpdateApplyState
} from '@/store/updates'

import { UpdatesOverlay } from './updates-overlay'

afterEach((): void => {
  cleanup()
  $updateOverlayOpen.set(false)
  resetUpdateApplyState()
})

it('a failed backend update shows its updater output in the error box', async () => {
  $updateOverlayTarget.set('backend')
  $updateOverlayOpen.set(true)
  $backendUpdateApply.set({
    applying: false,
    command: null,
    error: 'apply-failed',
    log: [
      { at: 1, message: 'Pulling origin/main', stage: 'pull' },
      { at: 2, message: 'error: venv rebuild failed (exit 3)', stage: 'pull' }
    ],
    message: 'Backend update failed.',
    percent: null,
    stage: 'error'
  })

  await act(async () => {
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <UpdatesOverlay />
      </I18nProvider>
    )
  })

  expect(screen.getByText(/venv rebuild failed \(exit 3\)/)).toBeTruthy()
  expect(screen.getByText(en.updates.errorTitle)).toBeTruthy()
})
