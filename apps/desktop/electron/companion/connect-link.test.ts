import { createRequire } from 'node:module'

import { expect, test } from 'vitest'

import { registerDeepLinkProtocol } from '../deep-link-protocol'

import { COMPANION_PROTOCOL, CONNECT_LINK, isCompanionLaunch, isConnectLink, PROTOCOL_HANDLER_ARGS } from './connect-link'

test('only the exact pairing link is accepted from the website', () => {
  expect(isConnectLink(CONNECT_LINK)).toBe(true)

  for (const other of ['ocade-companion://connect?x=1', 'ocade-companion://connect/', 'ocade-companion://run',
    'ocade-companion://connect#x', 'https://ocade.in', '--companion', undefined, 7]) {
    expect(isConnectLink(other)).toBe(false)
  }
})

test('a browser-launched pairing link starts the tray helper, never the full Desktop', () => {
  expect(isCompanionLaunch(['/opt/OCADE/ocade', CONNECT_LINK])).toBe(true)
  expect(isCompanionLaunch(['/opt/OCADE/ocade', '--companion'])).toBe(true)
  expect(isCompanionLaunch(['/opt/OCADE/ocade'])).toBe(false)
  expect(isCompanionLaunch(['/opt/OCADE/ocade', 'ocade://launch'])).toBe(false)
  expect(isCompanionLaunch(['/opt/OCADE/ocade', 'ocade-companion://run'])).toBe(false)
})

test('the OS handler registration carries the tray-helper flag, and never touches a dev or test run', () => {
  const calls: unknown[][] = []

  const app = { setAsDefaultProtocolClient: (...args: unknown[]) => { calls.push(args);

 return true } }

  const options = { app, protocol: COMPANION_PROTOCOL, defaultApp: false, argv: ['ocade'], execPath: '/opt/ocade',
    resolve: (entry: string) => `/abs/${entry}`, log: () => undefined, handlerArgs: PROTOCOL_HANDLER_ARGS }

  registerDeepLinkProtocol({ ...options, env: {} })
  expect(calls).toEqual([['ocade-companion', '/opt/ocade', ['--companion']]])

  calls.length = 0
  registerDeepLinkProtocol({ ...options, env: {}, defaultApp: true, argv: ['electron', '.'] })
  expect(calls).toEqual([['ocade-companion', '/opt/ocade', ['/abs/.', '--companion']]])

  calls.length = 0
  registerDeepLinkProtocol({ ...options, env: { OCADE_DESKTOP_SKIP_PROTOCOL_REGISTRATION: '1' } })
  expect(calls).toEqual([])
})

test('the installer declares the pairing scheme so packaged builds can receive the link', () => {
  const config = createRequire(import.meta.url)('../../electron-builder.config.cjs') as {
    protocols: { schemes: string[] }[]
  }

  const schemes = config.protocols.flatMap(p => p.schemes)

  expect(schemes).toContain('ocade-companion')
  expect(schemes).toContain('ocade')
})
