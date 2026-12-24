import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  vi.resetModules()
  window.localStorage.clear()
})

afterEach(() => {
  window.localStorage.clear()
})

// Dynamic imports intentionally reload the renderer stores; static imports would retain the old launch.
async function renderer() {
  const { $shellChoice } = await import('./shell-variant')
  $shellChoice.set(true)

  return {
    guide: await import('./setup-guide'),
    onboarding: await import('./onboarding'),
    phase: (await import('./onboarding-phase')).$setupGuidePhase
  }
}

function backend() {
  let state = { run: true, eligible: true, started: false, step: 'preferences' }

  const request = vi.fn(async (method: string, params?: Record<string, unknown>) => {
    switch (method) {
      case 'onboarding.state':
        return state

      case 'onboarding.set_run':
        state = {
          ...state,
          run: params?.run === true,
          started: state.started || params?.run === true,
          step: typeof params?.step === 'string' ? params.step : state.step
        }

        return state

      case 'setup.status':
        return { provider_configured: true }

      case 'setup.runtime_check':
        return { ok: true }

      default:
        throw new Error(`Unexpected onboarding side effect: ${method}`)
    }
  })

  return request
}

it.each(['done', 'skipped'] as const)(
  'restores a %s guide in a fresh window from the backend alone',
  async outcome => {
    const request = backend()
    const first = await renderer()
    await first.guide.decideOnboarding(request as never)
    await first.guide.saveGuideStep('model')
    await first.onboarding.refreshOnboarding({ requestGateway: request as never })
    expect(first.phase.get()).toBe('shown')

    expect(await first.guide.finishOnboarding(outcome)).toBe(true)

    // A fresh window has no phase or storage latch; only the backend remembers the guide.
    vi.resetModules()
    window.localStorage.clear()
    const fresh = await renderer()
    expect(fresh.phase.get()).toBe('idle')
    await fresh.onboarding.refreshOnboarding({ requestGateway: request as never })
    await fresh.guide.decideOnboarding(request as never)

    expect(fresh.phase.get()).toBe('done')
  }
)
