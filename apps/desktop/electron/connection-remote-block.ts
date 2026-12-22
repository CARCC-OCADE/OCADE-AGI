import { normalizeRemoteBaseUrl, normalizeRemoteHeaders, normalizeRemoteProfileName } from './connection-config'

// Build + validate a `{ url, authMode, token }` remote block. OAuth gateways
// authenticate via the login-window session cookie (verified at connect time in
// resolveRemoteBackend), so only token-auth remotes require a saved token.
export function buildRemoteBlock(
  decrypt: (secret: unknown) => string,
  remoteUrl: string,
  authMode: string,
  token: any,
  headers?: object,
  remoteProfile?: string
) {
  if (authMode !== 'oauth' && !decrypt(token)) {
    throw new Error('Remote gateway session token is required.')
  }

  const block: {
    url: string
    authMode: string
    token: object
    headers?: object
    remoteProfile?: string
  } = {
    url: normalizeRemoteBaseUrl(remoteUrl),
    authMode,
    token
  }

  const remoteHeaders = normalizeRemoteHeaders(headers)

  if (Object.keys(remoteHeaders).length > 0) {
    block.headers = remoteHeaders
  }

  const remoteProfileName = normalizeRemoteProfileName(remoteProfile)

  if (remoteProfileName) {
    block.remoteProfile = remoteProfileName.remoteProfile
  }

  return block
}
