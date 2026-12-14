import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import {
  coreAppEnv,
  createCoreSandbox,
  launchCoreApp,
  ocadeCli,
  recordWebSockets,
  send,
  settleFirstTimeSplash,
  waitForInteractive,
  writeProviderHome
} from './harness'
import { startScriptedProvider } from './provider'

test('Electron submits a turn and the gateway discovers a real native window', async () => {
  test.setTimeout(540_000)
  const sandbox = createCoreSandbox('native')
  const provider = await startScriptedProvider()
  try {
    writeProviderHome(
      sandbox.ocadeHome,
      provider.url,
      'platform_toolsets:\n  cli: [computer_use]\n  desktop: [computer_use]\ntools:\n  tool_search:\n    defer: []\n',
      'manual'
    )
    const install = ocadeCli(sandbox, ['computer-use', 'install'])
    expect(install.code, 'install the pinned cua-driver').toBe(0)
    const { app, page } = await launchCoreApp(coreAppEnv(sandbox))
    try {
      await settleFirstTimeSplash(page)
      await waitForInteractive(app, page)
      const ws = recordWebSockets(page)
      const title = 'OCADE probe ' + randomUUID()
      // The probe title is never sent in the prompt or provider response.
      const probeReady = app.waitForEvent('window')
      await app.evaluate(async ({ BrowserWindow }, name) => {
        const probe = new BrowserWindow({ width: 360, height: 180, title: name, show: false })
        await probe.loadURL(
          'data:text/html,<title>' + encodeURIComponent(name) + '</title><input autofocus aria-label="Probe">'
        )
        probe.setTitle(name)
        probe.showInactive()
      }, title)
      const probePage = await probeReady
      const marker = 'U1-native'
      provider.script(marker, [
        { toolCalls: [{ name: 'computer_use', args: { action: 'list_windows' } }] },
        { text: ['Window discovery completed'] }
      ])
      await send(page, marker + ' list the visible windows', 'Enter', ws)
      await expect
        .poll(
          () => {
            const next = provider.completions.find(c => c.marker === marker && c.step === 1)
            return Boolean(
              next?.body.messages.some(
                (m: { role: string; content: unknown }) =>
                  m.role === 'tool' && JSON.stringify(m.content).includes(title)
              )
            )
          },
          { timeout: 120_000, message: 'native probe title reached the model through the tool result' }
        )
        .toBe(true)
      await expect(page.getByText('Window discovery completed').first()).toBeVisible()
      const next = provider.completions.find(c => c.marker === marker && c.step === 1)
      const listing = next?.body.messages.find(
        (m: { role: string; content: unknown }) => m.role === 'tool' && JSON.stringify(m.content).includes(title)
      )
      const probe = JSON.parse(listing.content).windows.find((w: { title: string }) => w.title === title)
      expect(probe.pid).toBe(app.process().pid)
      expect(probe.window_id).toBeGreaterThan(0)
      const payload = randomUUID()
      provider.script('U2-input', [
        {
          toolCalls: [
            {
              name: 'computer_use',
              args: { action: 'capture', mode: 'ax', pid: probe.pid, window_id: probe.window_id }
            }
          ]
        },
        { toolCalls: [{ name: 'computer_use', args: { action: 'type', text: payload, delivery_mode: 'background' } }] },
        { text: ['Probe completed'] }
      ])
      await send(page, 'U2-input enter the test value into the probe', 'Enter', ws)
      const approve = page.locator('[data-approval-run]').filter({ visible: true })
      await expect(approve).toHaveCount(1, { timeout: 120_000 })
      await expect(probePage.locator('input')).toHaveValue('')
      await approve.click()
      await expect(probePage.locator('input')).toHaveValue(payload)
    } finally {
      await app.close()
    }
  } finally {
    await provider.close()
    sandbox.cleanup()
  }
})
