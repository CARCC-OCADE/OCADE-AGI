interface Identity { userId: string }
export interface KeyMetadata { configured: boolean; lastFour?: string; updatedAt?: string }
export interface KeyDependencies {
  verifyJwt(token: string): Promise<Identity | null>
  metadata(userId: string): Promise<KeyMetadata>
  save(userId: string, key: string): Promise<void>
  remove(userId: string): Promise<void>
  validate(key: string): Promise<'valid' | 'invalid' | 'quota' | 'unavailable'>
  /** Whether this user may spend one paid validation now. Each POST makes one. */
  admitValidation(userId: string): boolean
}

function reply(status: number, value: unknown): Response {
  return Response.json(value, { status, headers: {
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': 'https://ocade.in', 'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS'
  } })
}

function refusal(request: Request): Response | null {
  if (request.headers.get('Origin') !== 'https://ocade.in') {return reply(403, { error: 'origin_not_allowed' })}

  if (!['GET', 'POST', 'DELETE', 'OPTIONS'].includes(request.method)) {return reply(405, { error: 'method_not_allowed' })}

  if (request.method === 'POST' && !request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {return reply(415, { error: 'content_type_required' })}

  if (Number(request.headers.get('Content-Length')) > 2048) {return reply(413, { error: 'request_too_large' })}

  return null
}

async function saveKey(request: Request, deps: KeyDependencies, userId: string): Promise<Response> {
  const text = await request.text()

  if (new TextEncoder().encode(text).length > 2048) {return reply(413, { error: 'request_too_large' })}
  let body: unknown

  try { body = JSON.parse(text) } catch { return reply(400, { error: 'invalid_json' }) }

  if (!body || typeof body !== 'object' || !('key' in body) || typeof body.key !== 'string' || !/^[A-Za-z0-9_-]{20,256}$/.test(body.key)) {return reply(400, { error: 'invalid_key' })}
  const result = await deps.validate(body.key)
  const errors = { invalid: [400, 'provider_refused'], quota: [429, 'provider_quota'], unavailable: [503, 'provider_unavailable'] } as const

  if (result !== 'valid') {return reply(errors[result][0], { error: errors[result][1] })}
  await deps.save(userId, body.key)

  return reply(200, await deps.metadata(userId))
}

/** JWT identity owns every operation; request bodies cannot choose an account. */
export async function handleProviderKeys(request: Request, deps: KeyDependencies): Promise<Response> {
  const invalid = refusal(request)

  if (invalid) {return invalid}

  if (request.method === 'OPTIONS') {return new Response(null, { status: 204, headers: reply(200, {}).headers })}
  const token = /^Bearer\s+([^\s]+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1]

  if (!token) {return reply(401, { error: 'authentication_required' })}

  try {
    const identity = await deps.verifyJwt(token)

    if (!identity) {return reply(401, { error: 'authentication_required' })}

    if (request.method === 'GET') {return reply(200, await deps.metadata(identity.userId))}

    if (request.method === 'POST') {
      // Checked after auth so an allowance belongs to a verified user, and before
      // the body is read so a refused request never reaches the paid provider call.
      if (!deps.admitValidation(identity.userId)) {return reply(429, { error: 'rate_limited' })}

      return await saveKey(request, deps, identity.userId)
    }
    await deps.remove(identity.userId)

    return reply(200, { configured: false })
  } catch { return reply(503, { error: 'service_unavailable' }) }
}
