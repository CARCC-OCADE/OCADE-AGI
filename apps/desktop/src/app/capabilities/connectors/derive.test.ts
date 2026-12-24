import { describe, expect, it } from 'vitest'

import { joinLocalServers } from './data/join'
import { cardKey, deriveCards, hostedWay } from './derive'
import type { HostedConnectorInput } from './types'

const LINEAR: HostedConnectorInput = { connected: false, enabled: true, slug: 'linear' }

function cardsFor(localStatus: 'needs-auth' | 'ok') {
  const local = joinLocalServers({
    servers: { linear: { auth: 'oauth', url: 'https://mcp.linear.app/mcp' } },
    status: { linear: localStatus }
  })

  return deriveCards({ hosted: [LINEAR], local })
}

describe('a configured server that shares a name with a hosted connector', () => {
  it('keeps its own card beside the hosted card, each with its own action', () => {
    const cards = cardsFor('needs-auth')
    const hosted = cards.find(card => card.residency === 'hosted')
    const local = cards.find(card => card.residency === 'local')

    expect(cards.map(cardKey)).toEqual(['hosted:linear', 'local:linear'])

    expect(hosted?.ways.local).toBeNull()
    expect(hosted?.verb).toBe('connect')

    expect(local?.ways.hosted).toBeNull()
    expect(local?.ways.local).toMatchObject({
      serverEnabled: true,
      serverName: 'linear',
      target: 'https://mcp.linear.app/mcp'
    })
    expect(local?.verb).toBe('authenticate')
  })

  it('reports the server as on without borrowing the hosted card state', () => {
    const local = cardsFor('ok').find(card => card.residency === 'local')

    expect(local).toMatchObject({ state: 'connected', stateWord: 'serverOn' })
  })
})

describe('what a hosted app offers, from the state the gateway lists', () => {
  const way = (row: Partial<HostedConnectorInput>) => {
    const { state, verb } = hostedWay({ ...LINEAR, ...row })

    return { state, verb }
  }

  it('connects a new app and repairs a lost connection', () => {
    expect(way({})).toEqual({ state: 'available', verb: 'connect' })
    expect(way({ connected: true, connectionStatus: 'active' })).toEqual({ state: 'connected', verb: undefined })

    for (const connected of [true, false]) {
      expect(way({ connected, connectionStatus: 'expired' })).toEqual({ state: 'expired', verb: 'reconnect' })
      expect(way({ connected, connectionStatus: 'failed' })).toEqual({ state: 'broken', verb: 'tryAgain' })
    }
  })

  it('waits only for a sign-in this window has open; one left pending elsewhere can be started again', () => {
    expect(way({ connectionStatus: 'pending', signingIn: true })).toEqual({ state: 'connecting', verb: 'stopWaiting' })
    expect(way({ connectionStatus: 'pending' })).toEqual({ state: 'available', verb: 'connect' })
  })

  it('offers nothing for an app the gateway turned off', () => {
    expect(way({ connected: true, connectionStatus: 'active', enabled: false })).toEqual({ state: 'off', verb: undefined })
  })
})
