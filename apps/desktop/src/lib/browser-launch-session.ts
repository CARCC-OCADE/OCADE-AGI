import { GatewayReauthRequiredError } from '@ocade/shared'

export const WEBAPP_LAUNCH_REQUIRED = 'Run ocade webapp on this computer to sign this browser in.'

/** The page that served this tab has no OCADE behind it (a static host, or a stopped webapp). Boot
 * fails with this once its retries run out, and the startup overlay shows the connect view. */
export const WEBAPP_GATEWAY_UNREACHABLE = 'OCADE is not reachable from this page.'

/**
 * This tab holds no credential the gateway accepts, and only a new launch link signs it in. The
 * reconnect loop stops on this error and the startup overlay shows the Webapp sign-in view.
 */
export function webappSignInRequired(): GatewayReauthRequiredError {
  return new GatewayReauthRequiredError(WEBAPP_LAUNCH_REQUIRED)
}

/** Where this tab keeps its launch-link grant for the Webapp at ``basePath`` on this origin. */
export function webappSessionKey(basePath: string): string {
  return `ocade.webapp.session.v1:${JSON.stringify([window.location.origin, basePath])}`
}

/**
 * This tab's credential, which the launch and child-window pages (``/webapp/launch``,
 * ``/webapp/window``) leave in its sessionStorage. It never travels in a URL: the browser would keep
 * that in its history. Reloads keep only this tab's grant.
 */
export function readWebappSession(basePath: string): string {
  try { return sessionStorage.getItem(webappSessionKey(basePath)) || '' } catch { return '' }
}
