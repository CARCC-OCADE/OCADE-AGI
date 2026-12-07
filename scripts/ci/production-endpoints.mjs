import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const ORIGIN = 'https://ocade.in'
const PROJECT = 'https://sazhgaisyhkdbrooycdv.supabase.co'

class ProbeFailure extends Error {}

function requireCondition(condition, code) {
  if (!condition) throw new ProbeFailure(code)
}

async function boundedText(response, maximum = 1_048_576) {
  requireCondition(response.body, 'empty_response')
  const reader = response.body.getReader()
  const chunks = []
  let length = 0
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      length += part.value.byteLength
      requireCondition(length <= maximum, 'response_too_large')
      chunks.push(part.value)
    }
    return Buffer.concat(chunks).toString('utf8')
  } finally {
    await reader.cancel()
  }
}

async function landing(response) {
  requireCondition(response.status === 200, 'landing_status')
  requireCondition(response.headers.get('content-type')?.includes('text/html'), 'landing_content_type')
  requireCondition(/<title[^>]*>[^<]*OCADE/i.test(await boundedText(response)), 'landing_identity')
}

function secureRedirect(response) {
  requireCondition([301, 302, 307, 308].includes(response.status), 'https_redirect_status')
  const destination = new URL(response.headers.get('location') || '', 'http://ocade.in')
  requireCondition(destination.origin === ORIGIN, 'https_redirect_destination')
}

function wwwRoute(response) {
  if (response.status === 200) {
    requireCondition(response.headers.get('content-type')?.includes('text/html'), 'www_content_type')
  } else {
    secureRedirect(response)
  }
}

async function clientMetadata(response) {
  requireCondition(response.status === 200, 'oauth_metadata_status')
  requireCondition(response.headers.get('content-type')?.includes('application/json'), 'oauth_metadata_type')
  const value = JSON.parse(await boundedText(response, 32_768))
  requireCondition(value.client_id === `${ORIGIN}/oauth/client-metadata.json`, 'oauth_client_identity')
  requireCondition(Array.isArray(value.grant_types) && value.grant_types.includes('authorization_code'), 'oauth_authorization_grant')
  requireCondition(response.headers.get('x-content-type-options') === 'nosniff', 'oauth_content_sniffing')
}

const checks = [
  { name: 'landing', url: ORIGIN, validate: landing },
  { name: 'https-redirect', url: 'http://ocade.in', validate: secureRedirect },
  { name: 'www-route', url: 'https://www.ocade.in', init: () => ({ method: 'HEAD' }), validate: wwwRoute },
  { name: 'oauth-client-metadata', url: `${ORIGIN}/oauth/client-metadata.json`, validate: clientMetadata },
  {
    name: 'unsigned-device-refused', url: `${ORIGIN}/api/jarvis/device`,
    init: () => ({ method: 'POST', headers: { 'content-type': 'application/json', 'x-ocade-protocol': '1',
      'x-ocade-timestamp': String(Date.now()) },
    body: JSON.stringify({ results: [], capabilities: {}, running: [] }) }),
    validate: response => requireCondition(response.status === 401, 'device_authentication_status')
  },
  {
    name: 'database-key-required', url: `${PROJECT}/rest/v1/profiles?select=id&limit=1`,
    validate: response => requireCondition(response.status === 401, 'database_authentication_status')
  }
]

/** Read-only probes. No credentials, response bodies or customer records enter the receipt. */
export async function runEndpointChecks(transport = fetch) {
  const results = []
  for (const check of checks) {
    const started = performance.now()
    let response
    let error
    try {
      response = await transport(check.url, { ...check.init?.(), redirect: 'manual', signal: AbortSignal.timeout(20_000) })
      await check.validate(response)
    } catch (cause) {
      error = cause instanceof ProbeFailure ? cause.message : 'request_or_response_failed'
    } finally {
      if (response?.body && !response.body.locked) {
        try {
          await response.body.cancel()
        } catch {
          error ??= 'response_cleanup_failed'
        }
      }
    }
    results.push({ name: check.name, url: check.url, status: response?.status ?? null,
      passed: !error, durationMs: Math.round(performance.now() - started), ...(error ? { error } : {}) })
  }
  return { checkedAt: new Date().toISOString(), passed: results.every(result => result.passed), results }
}

async function main() {
  const { values } = parseArgs({ options: { output: { type: 'string' } } })
  const receipt = await runEndpointChecks()
  if (values.output) {
    await fs.mkdir(path.dirname(values.output), { recursive: true })
    await fs.writeFile(values.output, `${JSON.stringify(receipt, null, 2)}\n`)
  }
  for (const result of receipt.results) console.log(`${result.passed ? 'PASS' : 'FAIL'} ${result.name} HTTP ${result.status ?? 'unavailable'}`)
  if (!receipt.passed) process.exitCode = 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main()
