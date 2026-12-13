/**
 * Provider probes for customer keys. A probe sends the key only to its configured endpoint,
 * never follows a redirect, and reports one category instead of provider text, so no response
 * or thrown error can echo the key back to the client.
 */
import { keyCheckFromStatus } from './validation.ts'

export type Provider = 'google' | 'openai_compatible'
export type ProbeResult = 'valid' | 'invalid' | 'quota' | 'unavailable' | 'unreachable'
  | 'model_unavailable' | 'endpoint_not_found' | 'endpoint_refused'
export interface Candidate { provider: Provider; key: string; baseUrl?: string; model?: string }
export type Transport = (url: string, init: RequestInit) => Promise<Response>

const PROBE_TIMEOUT_MS = 10000
const MAX_ENDPOINT_LENGTH = 512

/** The pinned Google model; a stored Gemini key is only ever probed against this model. */
const GOOGLE_MODEL = 'gemini-3.5-flash-lite'

/** Public HTTPS hosts only: no IP literals, no single-label or private-suffix names, no credentials or query. */
export function allowedEndpoint(raw: string): URL | null {
  if (raw.length > MAX_ENDPOINT_LENGTH) {return null}
  let url: URL

  try { url = new URL(raw) } catch { return null }
  const host = url.hostname
  const plain = url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash

  if (!plain || !host.includes('.') || host.includes(':') || /^[\d.]+$/.test(host)) {return null}

  return /\.(local|localhost|localdomain|internal)$/.test(host) ? null : url
}

interface Plan { url: string; headers: Record<string, string> }

function googlePlan(candidate: Candidate): Plan {
  return { url: `https://generativelanguage.googleapis.com/v1beta/models/${GOOGLE_MODEL}`, headers: { 'x-goog-api-key': candidate.key } }
}

function compatiblePlan(candidate: Candidate): Plan | null {
  const base = candidate.baseUrl === undefined ? null : allowedEndpoint(candidate.baseUrl)

  if (!base) {return null}

  return { url: `${base.origin}${base.pathname.replace(/\/+$/, '')}/models`, headers: { Authorization: `Bearer ${candidate.key}` } }
}

const PLANS: Record<Provider, (candidate: Candidate) => Plan | null> = { google: googlePlan, openai_compatible: compatiblePlan }

/** A 404 names the model or endpoint, not the key, so it never reads as an invalid key. Other statuses keep the shared mapping. */
function failure(provider: Provider, status: number): ProbeResult {
  if (status === 404) {return provider === 'google' ? 'model_unavailable' : 'endpoint_not_found'}

  return keyCheckFromStatus(status)
}

/** Model ids an OpenAI-style listing advertises, or null when the body has no such list. */
async function listedModelIds(response: Response): Promise<string[] | null> {
  try {
    const body = await response.json() as { data?: unknown }

    if (!Array.isArray(body.data)) {return null}

    return body.data.map(item => (item as { id?: unknown }).id).filter((id): id is string => typeof id === 'string')
  } catch { return null }
}

export async function probeProvider(candidate: Candidate, transport: Transport = fetch): Promise<ProbeResult> {
  const plan = PLANS[candidate.provider](candidate)

  if (!plan) {return 'endpoint_refused'}
  let response: Response

  try {
    response = await transport(plan.url, { method: 'GET', headers: plan.headers, redirect: 'error', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) })
  } catch { return 'unreachable' }

  if (!response.ok) {
    await response.body?.cancel()

    return failure(candidate.provider, response.status)
  }

  if (candidate.provider === 'google' || candidate.model === undefined) {
    await response.body?.cancel()

    return 'valid'
  }
  const ids = await listedModelIds(response)

  // An endpoint that does not publish a model list cannot disprove the model, so the key still counts as valid.
  return ids === null || ids.length === 0 || ids.includes(candidate.model) ? 'valid' : 'model_unavailable'
}
