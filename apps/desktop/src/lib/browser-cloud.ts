import type { DesktopCloudAgentSignInResult, DesktopCloudStatus, OcadeApiRequest } from '@/global'
import type { BrowserSavedConnections } from '@/lib/browser-saved-connections'

type Api = <T>(request: OcadeApiRequest) => Promise<T>

/**
 * Cloud agents for the Webapp. The hosted cloud-agent directory is no longer offered, so a browser
 * tab is always signed out and discovers no agents; nothing here calls a hosted service.
 */
export function createBrowserCloudBridge(_deps: {
  api: Api
  relays: BrowserSavedConnections | null
}): Window['ocadeDesktop']['cloud'] {
  const status = async (): Promise<DesktopCloudStatus> => ({ portalBaseUrl: '', signedIn: false })

  return {
    status,
    login: async () => ({ ...(await status()), ok: false }),
    logout: async () => ({ ...(await status()), ok: false }),
    discover: async () => ({ agents: [], org: null }),
    agentSignIn: async (dashboardUrl: string): Promise<DesktopCloudAgentSignInResult> => ({
      baseUrl: dashboardUrl,
      connected: false
    })
  }
}
