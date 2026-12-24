// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { queryClient } from '@/lib/query-client'
import { setPrimaryGateway, setPrimaryGatewayConnectionId } from '@/store/gateway'

import { $accountOperations } from './account-operations'
import { useConnectConnector } from './mutations'
import { useHostedConnectors } from './queries'

const row = { connected: true, connection_status: 'active', connector: 'notion', enabled: true, gateway_disabled_tools: [] }

function gateway(replies: Record<string, () => object>) {
  const request = vi.fn(async (method: string, _params: object) => {
    const reply = replies[method]

    if (!reply) {
      throw new Error(`no handler for ${method}`)
    }

    return reply()
  })

  // SAFETY: the page's queries call only `request` on the primary socket.
  setPrimaryGateway({ request } as never)
  setPrimaryGatewayConnectionId('connection-1')

  return request
}

// The page invalidates through the app's one query client, so the hooks run on it too.
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
)

afterEach(() => {
  cleanup()
  queryClient.clear()
  $accountOperations.set({})
  setPrimaryGateway(null)
})

describe('the hosted connector list', () => {
  it('is quietly unavailable, not failed, when no self-hosted gateway is configured', async () => {
    const request = gateway({ 'connectors.list': () => ({ available: false, connectors: [] }) })
    const { result } = renderHook(() => useHostedConnectors('default'), { wrapper })

    await waitFor(() => expect(result.current.phase).toBe('unavailable'))
    expect(result.current.rows).toEqual([])
    // The list is the only hosted read the backend serves.
    expect(new Set(request.mock.calls.map(([method]) => method))).toEqual(new Set(['connectors.list']))
  })

  it('reports a list the gateway refused as failed', async () => {
    gateway({})
    const { result } = renderHook(() => useHostedConnectors('default'), { wrapper })

    await waitFor(() => expect(result.current.phase).toBe('failed'))
  })

  it('is re-read when a sign-in is given up', async () => {
    const request = gateway({
      'connection.respond': () => ({ settled: true, status: 'ok' }),
      'connectors.connect': () => ({ deadline_at: 0, op_id: 'op1', seq: 1, settled: false, targets: [] }),
      'connectors.list': () => ({ available: true, connectors: [row] })
    })

    const { result } = renderHook(
      () => ({ connector: useConnectConnector('default'), hosted: useHostedConnectors('default') }),
      { wrapper }
    )

    await waitFor(() => expect(result.current.hosted.rows).toHaveLength(1))
    await act(async () => void (await result.current.connector.connect('notion', { reconnect: true })))
    expect(Object.keys($accountOperations.get())).toEqual(['op1'])

    await act(async () => void (await result.current.connector.giveUp('op1')))

    expect($accountOperations.get()).toEqual({})
    expect(request.mock.calls.find(([method]) => method === 'connectors.connect')?.[1]).toEqual({
      connectors: ['notion'],
      owner: { type: 'account' },
      reconnect: true
    })
    await waitFor(() =>
      expect(request.mock.calls.filter(([method]) => method === 'connectors.list')).toHaveLength(2)
    )
  })
})
