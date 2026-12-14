import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import {
  coreAppEnv, createCoreSandbox, launchCoreApp, ocadeCli, recordWebSockets, send,
  settleFirstTimeSplash, waitForInteractive, writeProviderHome
} from './harness'
import { startScriptedProvider } from './provider'

test('Electron submits a turn and the gateway discovers a real native window', async () => {
  test.setTimeout(540_000)
  const sandbox = createCoreSandbox('native')
  const provider = await startScriptedProvider()
  try {
    writeProviderHome(sandbox.ocadeHome, provider.url,
      'platform_toolsets:\n  cli: [computer_use]\n  desktop: [computer_use]\ntools:\n  tool_search:\n    defer: []\n', 'manual')
    const install = ocadeCli(sandbox, ['computer-use', 'install'])
    expect(install.code, 'install the pinned cua-driver').toBe(0)
    const { app, page } = await launchCoreApp(coreAppEnv(sandbox))
    try {
      await settleFirstTimeSplash(page)
      await waitForInteractive(app, page)
      const ws = recordWebSockets(page)
      const title = 'OCADE probe ' + randomUUID()
      // The probe title is never sent in the prompt or provider response.
      await app.evaluate(async ({ BrowserWindow }, name) => {
        const probe = new BrowserWindow({ width: 360, height: 180, title: name, show: false })
        await probe.loadURL('data:text/html,<title>' + encodeURIComponent(name) + '</title>')
        probe.setTitle(name)
        probe.showInactive()
      }, title)
      const marker = 'U1-native'
      provider.script(marker, [
        { toolCalls: [{ name: 'computer_use', args: { action: 'list_windows' } }] },
        { text: ['Window discovery completed'] }
      ])
      await send(page, marker + ' list the visible windows', 'Enter', ws)
      await expect.poll(() => {
        const next = provider.completions.find(c => c.marker === marker && c.step === 1)
        return Boolean(next?.body.messages.some((m: { role: string; content: unknown }) =>
          m.role === 'tool' && JSON.stringify(m.content).includes(title)))
      }, { timeout: 120_000, message: 'native probe title reached the model through the tool result' }).toBe(true)
      await expect(page.getByText('Window discovery completed').first()).toBeVisible()
    } finally {
      await app.close()
    }
  } finally {
    await provider.close()
    sandbox.cleanup()
  }
})
