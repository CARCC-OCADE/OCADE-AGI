import fs from 'node:fs'
import path from 'node:path'

import { app, dialog, Menu, nativeImage, Notification, safeStorage, shell, Tray } from 'electron'

import { appIconCandidates, resolveAppIcon } from '../app-icon'
import { resolveDesktopUserData } from '../data-paths'
import { registerDeepLinkProtocol } from '../deep-link-protocol'
import { watchLinuxTrayHost } from '../tray-host'

import { COMPANION_ORIGIN, CompanionClient, type ComputerConnection } from './client'
import { COMPANION_PROTOCOL, isConnectLink, PROTOCOL_HANDLER_ARGS } from './connect-link'
import { CompanionError } from './error'
import { CompanionIdentity } from './identity'
import { readRunMode, type RunMode, shouldQuitAfterTask, writeRunMode } from './run-mode'

// Electron honours login-item `args` only on Windows; elsewhere the item would start the full
// Desktop, so consented startup is offered on Windows alone.
const STARTUP_ARGS = ['--companion']
const STARTUP_SUPPORTED = process.platform === 'win32'

function startsAtLogin(): boolean {
  return STARTUP_SUPPORTED && app.getLoginItemSettings({ args: STARTUP_ARGS }).openAtLogin
}

class CompanionTray {
  private tray: Tray | null = null
  private client: CompanionClient | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private stopWatching: (() => void) | undefined
  private generation = 0
  private closing = false
  private operation = false
  private connection: ComputerConnection | null = null
  private status = 'Not connected'

  private mode: RunMode
  private wasBusy = false

  constructor(private readonly identityFile: string, private readonly modeFile: string) { this.mode = readRunMode(modeFile) }

  async start(): Promise<void> {
    if (process.platform === 'linux') {
      this.stopWatching = await watchLinuxTrayHost(() => {
        this.close()

        if (Notification.isSupported()) {
          new Notification({ title: 'OCADE Companion stopped', body: 'The system tray is unavailable. This computer is offline.' }).show()
        }

        app.quit()
      })
    }

    if (this.closing) { return }

    const icon = resolveAppIcon(appIconCandidates({
      appRoot: app.getAppPath(), isWindows: process.platform === 'win32', resourcesPath: process.resourcesPath,
      unpackedPathFor: file => file.replace(/app\.asar(?=[/\\])/, 'app.asar.unpacked')
    }))

    if (!icon) { throw new CompanionError('The Companion tray icon is missing. Reinstall the verified application.') }

    this.tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 20, height: 20 }))
    app.on('before-quit', () => this.close())

    try {
      const identity = CompanionIdentity.open(this.identityFile, safeStorage)

      if (identity?.deviceId) {
        this.client = new CompanionClient(identity)
        this.status = 'Reconnecting…'
        void this.poll()
      }
    } catch {
      this.status = 'Unlock the system keyring, or disconnect and pair again'
    }

    this.render()
    app.dock?.hide()
  }

  private render(): void {
    if (!this.tray || this.closing) { return }

    this.tray.setToolTip(`OCADE Companion — ${this.status}`)
    const active = this.connection?.state === 'connected'
    const work = active && this.connection?.busy && !this.operation
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'OCADE Companion', enabled: false },
      { label: this.status, enabled: false },
      ...(this.connection?.task ? [{ label: this.connection.task, enabled: false }] : []),
      { type: 'separator' },
      { label: this.client ? 'Open pairing / devices…' : 'Connect computer…', enabled: !this.operation,
        click: () => void this.action(() => this.connect()) },
      { label: 'Open OCADE', click: () => void this.action(() => shell.openExternal(`${COMPANION_ORIGIN}/ocade-jarvis`)) },
      { label: 'STOP', enabled: Boolean(work), click: () => void this.action(() => this.control('stop')) },
      { label: 'Pause / Take Over', enabled: Boolean(work), click: () => void this.action(() => this.control('pause')) },
      { label: 'Resume', enabled: Boolean(work), click: () => void this.action(() => this.control('resume')) },
      ...(STARTUP_SUPPORTED ? [{ label: 'Start when I sign in', type: 'checkbox' as const, checked: startsAtLogin(),
        enabled: Boolean(this.client) && !this.operation, click: () => void this.action(() => this.toggleStartup()) }] : []),
      { type: 'separator' },
      { label: 'Stay in tray: always on', type: 'radio' as const, checked: this.mode === 'always-on', click: () => this.setMode('always-on') },
      { label: 'Leave tray after each task', type: 'radio' as const, checked: this.mode === 'per-task', click: () => this.setMode('per-task') },
      { type: 'separator' },
      { label: 'Disconnect', enabled: fs.existsSync(this.identityFile) && !this.operation,
        click: () => void this.action(() => this.disconnect()) },
      { label: 'Quit', click: () => app.quit() }
    ]))
  }

  /** A website Connect button opens this link; the same consent dialog as the tray item still runs. */
  openConnectLink(): void {
    // Already paired: connect() shows the approval/devices dialog again instead of ignoring the click.
    void this.action(() => this.connect())
  }

  private async action(operation: () => Promise<void>): Promise<void> {
    if (this.operation || this.closing) { return }

    this.operation = true
    this.render()

    try {
      await operation()
    } catch (error) {
      if (this.closing) { return }

      const message = error instanceof CompanionError ? error.message :
        'The computer connection could not be updated. Check your connection and unlock the system keyring, then try again.'

      await dialog.showMessageBox({ type: 'error', title: 'OCADE Companion', message })
    } finally {
      this.operation = false
      this.render()
    }
  }

  private async connect(): Promise<void> {
    if (!this.client) {
      const consent = await dialog.showMessageBox({
        type: 'question', title: 'Connect this computer',
        message: 'Pair this computer with your account on ocade.in?',
        detail: 'Pairing does not grant application or file access. This connection build does not execute remote actions.',
        buttons: ['Connect', 'Cancel'], defaultId: 1, cancelId: 1
      })

      if (consent.response !== 0) { return }

      const identity = CompanionIdentity.open(this.identityFile, safeStorage) ?? CompanionIdentity.create(this.identityFile, safeStorage)
      this.client = new CompanionClient(identity)
    }

    const offer = await this.client.enroll('OCADE Companion', process.platform, app.getVersion())

    const choice = await dialog.showMessageBox({
      type: 'info', title: 'Approve this computer', message: 'Confirm this computer on ocade.in.',
      detail: `Compare the fingerprint shown on the website:\n${offer.fingerprint}\n\nNo passwords or private keys leave this computer.`,
      buttons: ['Open OCADE', 'Later'], defaultId: 0, cancelId: 1
    })

    if (choice.response === 0) { await shell.openExternal(offer.url) }

    this.status = 'Waiting for account approval'
    void this.poll()
  }

  private setMode(mode: RunMode): void {
    this.mode = mode
    writeRunMode(this.modeFile, mode)
    this.render()
  }

  private async toggleStartup(): Promise<void> {
    if (startsAtLogin()) {
      app.setLoginItemSettings({ openAtLogin: false, args: STARTUP_ARGS })

      return
    }

    const consent = await dialog.showMessageBox({
      type: 'question', title: 'Start OCADE Companion at sign-in',
      message: 'Start OCADE Companion automatically when you sign in to this computer?',
      detail: 'It stays in the system tray, uses only this paired account, and this build executes no remote actions. You can turn this off here at any time.',
      buttons: ['Start at sign-in', 'Cancel'], defaultId: 1, cancelId: 1
    })

    if (consent.response === 0) { app.setLoginItemSettings({ openAtLogin: true, args: STARTUP_ARGS }) }
  }

  private async poll(): Promise<void> {
    clearTimeout(this.timer)
    const client = this.client
    const generation = ++this.generation

    if (!client || this.closing) { return }

    let retry = true

    try {
      const connection = await client.poll()

      if (generation !== this.generation || this.closing) { return }

      const quitNow = shouldQuitAfterTask(this.mode, this.wasBusy, connection.busy)
      this.wasBusy = connection.state === 'connected' && connection.busy
      this.connection = connection

      if (quitNow) {
        app.quit()

        return
      }

      this.status = {
        pending: 'Waiting for account approval', connected: 'Connected — remote actions unavailable',
        revoked: 'Access revoked — disconnect before pairing again', expired: 'Pairing expired — disconnect and try again'
      }[connection.state]
      retry = connection.state === 'connected' || connection.state === 'pending'
    } catch {
      if (generation !== this.generation || this.closing) { return }

      this.connection = null
      this.status = 'Offline — retrying the connection'
    }

    this.render()

    if (retry) { this.timer = setTimeout(() => void this.poll(), this.connection ? 3_000 : 15_000) }
  }

  private async control(control: 'stop' | 'pause' | 'resume'): Promise<void> {
    await this.client?.control(control)
    await this.poll()
  }

  private async disconnect(): Promise<void> {
    ++this.generation
    clearTimeout(this.timer)
    this.connection = null
    this.status = 'Disconnecting…'
    this.render()
    const revoked = this.client ? await this.client.disconnect() : false
    fs.rmSync(this.identityFile, { force: true })

    if (STARTUP_SUPPORTED) { app.setLoginItemSettings({ openAtLogin: false, args: STARTUP_ARGS }) }

    this.client = null
    this.status = 'Disconnected'

    if (!revoked) {
      await dialog.showMessageBox({
        type: 'info', title: 'Disconnected on this computer', message: 'The local connection key was removed.',
        detail: 'OCADE could not confirm remote revocation. Remove this computer on ocade.in too. Unapproved pairing requests expire automatically.'
      })
    }
  }

  close(): void {
    if (this.closing) { return }

    this.closing = true
    ++this.generation
    clearTimeout(this.timer)
    this.client?.close()
    this.stopWatching?.()
    this.tray?.destroy()
  }
}

/** Explicit native mode; ordinary Desktop launch and its canonical gateway are unchanged. */
export async function startCompanion(): Promise<void> {
  const directory = path.join(resolveDesktopUserData(app.getPath('userData')), 'companion')
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  app.setPath('userData', directory)

  const connectLink = (args: readonly string[]) => args.some(isConnectLink)

  if (!app.requestSingleInstanceLock()) {
    app.quit()

    return
  }

  // macOS hands a clicked link to the running or newly launched app as `open-url`, never as argv,
  // and it can fire before the tray exists: remember it and open the consent dialog once ready.
  let tray: CompanionTray | null = null
  let linkWaiting = false

  app.on('open-url', (event, url) => {
    event.preventDefault()

    if (!isConnectLink(url)) { return }

    if (tray) { tray.openConnectLink() } else { linkWaiting = true }
  })

  await app.whenReady()
  const companion = new CompanionTray(path.join(directory, 'identity.json'), path.join(directory, 'run-mode.json'))
  tray = companion

  // Windows relaunches the registered command line with the link appended, so the flag travels
  // with it; Linux (.desktop file) and packaged macOS (Info.plist) start the binary with the link
  // alone, which entry.ts also recognises. A dev or test run leaves the user's handler untouched.
  registerDeepLinkProtocol({
    app, protocol: COMPANION_PROTOCOL, env: process.env, defaultApp: Boolean(process.defaultApp), argv: process.argv,
    execPath: process.execPath, resolve: path.resolve, log: line => console.log(line), handlerArgs: PROTOCOL_HANDLER_ARGS
  })
  app.on('second-instance', (_event, args) => { if (connectLink(args)) { companion.openConnectLink() } })

  try {
    await companion.start()

    if (linkWaiting || connectLink(process.argv)) { companion.openConnectLink() }
  } catch (error) {
    companion.close()

    const message = error instanceof CompanionError ? error.message :
      'A working system tray is required. Companion did not connect this computer.'

    await dialog.showMessageBox({ type: 'error', title: 'OCADE Companion', message })
    app.quit()
  }
}
