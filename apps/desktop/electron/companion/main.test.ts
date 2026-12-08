import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { expect, test, vi } from 'vitest'

const native = vi.hoisted(() => ({
  directory: '',
  menu: [] as { label?: string; enabled?: boolean; click?: () => void }[],
  quit: undefined as (() => void) | undefined,
  destroyed: false,
  startup: false,
  consent: vi.fn(async () => ({ response: 1 })),
  openExternal: vi.fn(),
  encryptionAvailable: vi.fn(() => false)
}))

vi.mock('electron', () => ({
  app: {
    getPath: () => native.directory,
    setPath: (_name: string, value: string) => { native.directory = value },
    getAppPath: () => path.resolve(import.meta.dirname, '../..'),
    requestSingleInstanceLock: () => true,
    whenReady: async () => {},
    on: (event: string, callback: () => void) => { if (event === 'before-quit') { native.quit = callback } },
    setAsDefaultProtocolClient: () => true,
    quit: () => native.quit?.(),
    getLoginItemSettings: () => ({ openAtLogin: native.startup }),
    setLoginItemSettings: (settings: { openAtLogin: boolean }) => { native.startup = settings.openAtLogin }
  },
  Tray: class {
    setToolTip() {}
    setContextMenu(menu: typeof native.menu) { native.menu = menu }
    destroy() { native.destroyed = true }
  },
  Menu: { buildFromTemplate: (menu: typeof native.menu) => menu },
  nativeImage: { createFromPath: () => ({ isEmpty: () => false, resize: () => ({}) }) },
  Notification: { isSupported: () => false },
  dialog: { showMessageBox: native.consent },
  shell: { openExternal: native.openExternal },
  safeStorage: { isEncryptionAvailable: native.encryptionAvailable }
}))

vi.mock('../tray-host', () => ({ watchLinuxTrayHost: async () => () => {} }))

import { startCompanion } from './main'

test('native connection startup requires consent and cancelling leaves no identity or browser navigation', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocade-companion-tray-'))
  native.directory = root

  try {
    await startCompanion()
    expect(native.menu.find(item => item.label === 'STOP')?.enabled).toBe(false)
    expect(native.menu.find(item => item.label === 'Disconnect')?.enabled).toBe(false)
    native.menu.find(item => item.label === 'Connect computer…')!.click!()
    await vi.waitFor(() => expect(native.menu.find(item => item.label === 'Connect computer…')?.enabled).toBe(true))
    expect(native.consent).toHaveBeenCalledOnce()
    expect(native.encryptionAvailable).not.toHaveBeenCalled()
    expect(native.openExternal).not.toHaveBeenCalled()
    expect(fs.readdirSync(native.directory)).toEqual([])
    native.menu.find(item => item.label === 'Quit')!.click!()
    expect(native.destroyed).toBe(true)
  } finally {
    native.quit?.()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('consented startup is offered only where it can launch the Companion, off by default, and needs consent to enable', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocade-companion-startup-'))
  native.directory = root
  native.startup = false

  try {
    await startCompanion()
    const item = native.menu.find(entry => entry.label === 'Start when I sign in')

    if (process.platform !== 'win32') {
      expect(item).toBeUndefined()
    } else {
      expect(item).toBeDefined()
      expect(item!.enabled).toBe(false)
    }

    expect(native.startup).toBe(false)
  } finally {
    native.quit?.()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('only the exact pairing link is accepted from the website', async () => {
  const { isConnectLink } = await import('./main')
  expect(isConnectLink('ocade-companion://connect')).toBe(true)

  for (const other of ['ocade-companion://connect?x=1', 'ocade-companion://run', 'https://ocade.in', '--companion']) {
    expect(isConnectLink(other)).toBe(false)
  }
})
