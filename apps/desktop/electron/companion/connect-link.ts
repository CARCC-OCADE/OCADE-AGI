/** The only link the web portal may use to reach the tray helper. */
export const COMPANION_PROTOCOL = 'ocade-companion'
export const CONNECT_LINK = `${COMPANION_PROTOCOL}://connect`

/** Only the exact pairing link counts; any other argument, host, scheme or query is ignored. */
export function isConnectLink(argument: unknown): boolean {
  return argument === CONNECT_LINK
}

/** True when a launch's argv asks for the tray helper, by flag or by the exact pairing link. */
export function isCompanionLaunch(argv: readonly unknown[]): boolean {
  return argv.some(arg => arg === '--companion' || isConnectLink(arg))
}

/**
 * Tray-helper start arguments for the OS protocol handler. Electron applies handler arguments on
 * Windows only; elsewhere the link alone reaches the binary and `isCompanionLaunch` recognises it.
 */
export const PROTOCOL_HANDLER_ARGS: readonly string[] = ['--companion']
