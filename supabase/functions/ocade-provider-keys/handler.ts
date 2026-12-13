import type { Candidate, Provider, ProbeResult } from './providers.ts'

interface Identity { userId: string }
export interface KeyMetadata { configured: boolean; lastFour?: string; updatedAt?: string }
export interface KeyDependencies {
  verifyJwt(token: string): Promise<Identity | null>
  /** Whatever storage returns for the account's masked record. Narrowed by `maskedMetadata`. */
  metadata(userId: string): Promise<unknown>
  readStored(userId: string): Promise<string | null>
  save(userId: string, key: string): Promise<void>
  remove(userId: string): Promise<void>
  validate(candidate: Candidate): Promise<ProbeResult>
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

/** Parsed once at the edge; the body can never choose the account, only what to test or store. */
type Command =
  | { kind: 'save'; key: string }
  | { kind: 'test'; candidate: Candidate }
  | { kind: 'test-saved' }
  | { kind: 'invalid'; error: string }

const MAX_BODY_BYTES = 2048
const KEY_PATTERN = /^[A-Za-z0-9_-]{20,256}$/
const MODEL_PATTERN = /^[A-Za-z0-9._:/-]{1,128}$/
const PROVIDERS: readonly Provider[] = ['google', 'openai_compatible']

/** A save only ever stores a Gemini key, so these are the refusals a save can return. */
const SAVE_REFUSALS: Record<Exclude<ProbeResult, 'valid'>, { status: number; error: string }> = {
  invalid: { status: 400, error: 'provider_refused' },
  quota: { status: 429, error: 'provider_quota' },
  unavailable: { status: 503, error: 'provider_unavailable' },
  unreachable: { status: 503, error: 'provider_unavailable' },
  model_unavailable: { status: 503, error: 'provider_model_unavailable' },
  endpoint_not_found: { status: 400, error: 'endpoint_not_found' },
  endpoint_refused: { status: 400, error: 'endpoint_refused' }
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

function optionalString(record: Record<string, unknown>, name: string): string | undefined | null {
  const value = record[name]

  if (value === undefined) {return undefined}

  return typeof value === 'string' ? value : null
}

function parseTest(record: Record<string, unknown>): Command {
  const provider = PROVIDERS.find(name => name === record.provider)
  const key = typeof record.key === 'string' && KEY_PATTERN.test(record.key) ? record.key : null
  const baseUrl = optionalString(record, 'baseUrl')
  const model = optionalString(record, 'model')

  if (!provider || !key || baseUrl === null || (model !== undefined && (model === null || !MODEL_PATTERN.test(model)))) {
    return { kind: 'invalid', error: 'invalid_request' }
  }

  return { kind: 'test', candidate: { provider, key, baseUrl, model } }
}

function parseCommand(body: unknown): Command {
  const record = body && typeof body === 'object' ? body as Record<string, unknown> : {}

  if (record.action === 'test-saved') {return { kind: 'test-saved' }}

  if (record.action === 'test') {return parseTest(record)}

  if (record.action !== undefined) {return { kind: 'invalid', error: 'invalid_request' }}

  if (typeof record.key !== 'string' || !KEY_PATTERN.test(record.key)) {return { kind: 'invalid', error: 'invalid_key' }}

  return record.provider === undefined || record.provider === 'google'
    ? { kind: 'save', key: record.key }
    : { kind: 'invalid', error: 'provider_unsupported' }
}

async function execute(command: Command, deps: KeyDependencies, userId: string): Promise<Response> {
  if (command.kind === 'invalid') {return reply(400, { error: command.error })}

  if (command.kind === 'test') {return reply(200, { result: await deps.validate(command.candidate) })}

  if (command.kind === 'test-saved') {
    const key = await deps.readStored(userId)

    return reply(200, { result: key === null ? 'not_configured' : await deps.validate({ provider: 'google', key }) })
  }
  const result = await deps.validate({ provider: 'google', key: command.key })

  if (result !== 'valid') {
    const refusal = SAVE_REFUSALS[result]

    return reply(refusal.status, { error: refusal.error })
  }
  await deps.save(userId, command.key)

  return reply(200, maskedMetadata(await deps.metadata(userId)))
}

async function post(request: Request, deps: KeyDependencies, userId: string): Promise<Response> {
  const text = await readBounded(request)

  if (text === null) {return reply(413, { error: 'request_too_large' })}
  let body: unknown

  try { body = JSON.parse(text) } catch { return reply(400, { error: 'invalid_json' }) }

  return await execute(parseCommand(body), deps, userId)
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

    if (request.method === 'POST') {return await post(request, deps, identity.userId)}
    await deps.remove(identity.userId)

    return reply(200, { configured: false })
  } catch { return reply(503, { error: 'service_unavailable' }) }
}
