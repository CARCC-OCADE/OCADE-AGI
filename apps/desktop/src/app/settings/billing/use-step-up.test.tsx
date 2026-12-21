import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { createElement, type PropsWithChildren } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const apiMocks = vi.hoisted(() => ({
  stepUp: vi.fn()
}))

const gatewayMock = vi.hoisted(() => {
  const handlers = new Map<string, Set<(event: unknown) => void>>()

  const gateway = {
    on: vi.fn((eventName: string, handler: (event: unknown) => void) => {
      let set = handlers.get(eventName)

      if (!set) {
        set = new Set()
        handlers.set(eventName, set)
      }

      set.add(handler)

      return () => set?.delete(handler)
    })
  }

  return {
    count: (eventName: string) => handlers.get(eventName)?.size ?? 0,
    emit: (eventName: string, event: unknown) => {
      handlers.get(eventName)?.forEach(handler => handler(event))
    },
    gateway,
    reset: () => {
      handlers.clear()
      gateway.on.mockClear()
    }
  }
})

vi.mock('@/store/gateway', async () => {
  const { atom } = (await vi.importActual('nanostores')) as { atom: (value: unknown) => unknown }

  return {
    $gateway: atom(gatewayMock.gateway)
  }
})

vi.mock('./api', () => ({
  useBillingApi: () => ({
    stepUp: apiMocks.stepUp
  })
}))

import { $stepUpInFlight, useStepUpFlow } from './use-step-up'

function createWrapper(client: QueryClient) {
  return function wrapper({ children }: PropsWithChildren) {
    return createElement(QueryClientProvider, { client }, children)
  }
}

beforeEach(() => {
  apiMocks.stepUp.mockReset()
  gatewayMock.reset()
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('useStepUpFlow', () => {
  it("one flow dismissing never resumes billing refetches during another flow's approval", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    let resolveStepUp: (value: unknown) => void = () => {}

    apiMocks.stepUp.mockReturnValue(new Promise(resolve => (resolveStepUp = resolve)))

    const owner = renderHook(() => useStepUpFlow(), { wrapper: createWrapper(client) })
    const other = renderHook(() => useStepUpFlow(), { wrapper: createWrapper(client) })

    act(() => {
      void owner.result.current.start()
    })
    expect($stepUpInFlight.get()).toBe(true)

    act(() => other.result.current.dismiss())
    expect($stepUpInFlight.get()).toBe(true)

    other.unmount()
    expect($stepUpInFlight.get()).toBe(true)

    await act(async () => resolveStepUp({ data: { granted: false, ok: true }, ok: true }))
    expect($stepUpInFlight.get()).toBe(false)
    owner.unmount()
  })
})
