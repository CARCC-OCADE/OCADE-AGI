/**
 * Ocade Cloud agents: their public host is `<label>.agents.carcc.com`
 * (staging `<label>.agents.staging-carcc.com`), the URL the portal gives
 * each agent. Cloud updates an agent by replacing its image, so nothing may run
 * `ocade update` against one.
 */

const OCADE_CLOUD_HOST_SUFFIXES = ['.agents.carcc.com', '.agents.staging-carcc.com']

/** Why an update target is skipped: the platform updates it. */
export const OCADE_CLOUD_MANAGED = 'cloud-managed'

export function isOcadeCloudUrl(url: null | string | undefined): boolean {
  if (!url) {
    return false
  }

  try {
    const host = new URL(url).hostname.toLowerCase()

    return OCADE_CLOUD_HOST_SUFFIXES.some(suffix => host.endsWith(suffix))
  } catch {
    return false
  }
}
