import type { KeyCheck } from './validation.ts'

interface Identity { userId: string }
export interface KeyMetadata { configured: boolean; lastFour?: string; updatedAt?: string }
export interface KeyDependencies {
  verifyJwt(token: string): Promise<Identity | null>
  /** Whatever storage returns for the account's masked record. Narrowed by `maskedMetadata`. */
  metadata(userId: string): Promise<unknown>
  save(userId: string, key: string): Promise<void>
  remove(userId: string): Promise<void>
  validate(key: string): Promise<KeyCheck>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Only the masked fields leave the boundary. Storage is trusted for the answer
 * and not for its shape: a record with anything more, or anything malformed,
 * is cut down to what the browser may show, and a malformed one reads as unset.
 */
export function maskedMetadata(value: unknown): KeyMetadata {
  if (!isRecord(value) || value.configured !== true) {return { configured: false }}

  return {
    configured: true,
    ...(typeof value.lastFour === 'string' && /^[A-Za-z0-9_-]{4}$/.test(value.lastFour) ? { lastFour: value.lastFour } : {}),
    ...(typeof value.updatedAt === 'string' && value.updatedAt.length <= 64 ? { updatedAt: value.updatedAt } : {}),
  }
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

  if (Number(request.headers.get('Content-Length')) > MAX_BODY_BYTES) {return reply(413, { error: 'request_too_large' })}

  return null
}

const MAX_BODY_BYTES = 2048

/** Stop reading at the cap so a chunked body without Content-Length cannot be buffered whole. */
async function readBounded(request: Request): Promise<string | null> {
  if (!request.body) {return ''}
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  for (;;) {
    const { done, value } = await reader.read()

    if (done) {break}
    total += value.length

    if (total > MAX_BODY_BYTES) {
      await reader.cancel()

      return null
    }

    chunks.push(value)
  }

  const bytes = new Uint8Array(total)
  let offset = 0

  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }

  return new TextDecoder().decode(bytes)
}

async function saveKey(request: Request, deps: KeyDependencies, userId: string): Promise<Response> {
  const text = await readBounded(request)

  if (text === null) {return reply(413, { error: 'request_too_large' })}
  let body: unknown

  try { body = JSON.parse(text) } catch { return reply(400, { error: 'invalid_json' }) }

  if (!body || typeof body !== 'object' || !('key' in body) || typeof body.key !== 'string' || !/^[A-Za-z0-9_-]{20,256}$/.test(body.key)) {return reply(400, { error: 'invalid_key' })}
  const result = await deps.validate(body.key)
  const errors = { invalid: [400, 'provider_refused'], quota: [429, 'provider_quota'], unavailable: [503, 'provider_unavailable'] } as const

  if (result !== 'valid') {return reply(errors[result][0], { error: errors[result][1] })}
  await deps.save(userId, body.key)

  return reply(200, maskedMetadata(await deps.metadata(userId)))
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

    if (request.method === 'GET') {return reply(200, maskedMetadata(await deps.metadata(identity.userId)))}

    if (request.method === 'POST') {return await saveKey(request, deps, identity.userId)}
    await deps.remove(identity.userId)

    return reply(200, { configured: false })
  } catch { return reply(503, { error: 'service_unavailable' }) }
}
