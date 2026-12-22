import type { ConnectionUpdatePayload } from '@ocade/shared/gateway-events'
import { afterEach, describe, expect, it } from 'vitest'

import {
  applyConnectionRequest,
  applyConnectionUpdate,
  resetConnectionOperationsForTests
} from '../app/connectionOperationStore.js'
import { getOverlayState, hasPromptOpen, patchOverlayState, resetOverlayState } from '../app/overlayStore.js'

describe('settled connection lines', () => {
  afterEach(resetConnectionOperationsForTests)

  it('tell the user the name the agent chose once an aliased account connects', () => {
    const target = { action: 'connect', alias: 'work', kind: 'connector', name: 'gmail', state: 'initiated' }

    applyConnectionRequest({ deadline_at: 0, op_id: 'op', seq: 1, targets: [target] } as never)

    const lines = applyConnectionUpdate({
      deadline_at: 0,
      op_id: 'op',
      seq: 2,
      settled: true,
      targets: [{ ...target, state: 'connected' }]
    } as unknown as ConnectionUpdatePayload)

    expect(lines).toEqual(['gmail (work): connected', 'OCADE named this gmail account work. Rename it anytime.'])
  })
})

describe('panels yield the keyboard to prompts', () => {
  afterEach(resetOverlayState)

  it('counts an agent question or a confirm as open, and a panel alone as not', () => {
    patchOverlayState({ pluginsHub: true })
    expect(hasPromptOpen(getOverlayState())).toBe(false)

    patchOverlayState({ confirm: { onConfirm: () => undefined, title: 'Remove?' } })
    expect(hasPromptOpen(getOverlayState())).toBe(true)

    patchOverlayState({ clarify: { choices: null, question: 'Which?', requestId: 'r1' } as never, confirm: null })
    expect(hasPromptOpen(getOverlayState())).toBe(true)
  })
})
