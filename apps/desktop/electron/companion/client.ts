import { CompanionError } from './error'
import type { CompanionIdentity } from './identity'
import { isDeviceId } from './identity'

export const COMPANION_ORIGIN = 'https://ocade.in'

export interface PairingOffer {
  url: string
  fingerprint: string
}

export interface ComputerConnection {
  state: 'pending' | 'connected' | 'revoked' | 'expired'
  busy: boolean
  task: string | null
}

type Control = 'stop' | 'pause' | 'resume'

interface BrokerResponse {
  status: number
  body: Record<string, unknown>
}

async function readResponse(response: Response): Promise<Record<string, unknown>> {
  if (!response.body) {
    throw new CompanionError('OCADE returned an empty connection response.')
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0

  try {
    for (;;) {
      const part = await reader.read()

      if (part.done) { break }

      length += part.value.length

      if (length > 65_536) {
        throw new CompanionError('OCADE returned an oversized connection response.')
      }

      chunks.push(part.value)
    }
  } finally {
    await reader.cancel()
  }

  const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CompanionError('OCADE returned an invalid connection response.')
  }

  return value as Record<string, unknown>
}

/** The existing production device protocol. This connection phase grants no execution capabilities. */
export class CompanionClient {
  private tail: Promise<unknown> = Promise.resolve()
  private closed = false
  private active: AbortController | null = null

  constructor(private readonly identity: CompanionIdentity, private readonly transport: typeof fetch = fetch) {}

  async enroll(name: string, platform: string, softwareVersion: string): Promise<PairingOffer> {
    if (!this.identity.deviceId) {
      const reply = await this.request('/api/jarvis/enroll', {
        publicKey: this.identity.publicKey, name, platform, kind: 'agent', softwareVersion
      })

      if (reply.status !== 200 || !isDeviceId(reply.body.deviceId) || reply.body.fingerprint !== this.identity.fingerprint) {
        throw new CompanionError('OCADE could not begin pairing. No computer access was granted.')
      }

      this.identity.setDeviceId(reply.body.deviceId)
    }

    return { url: `${COMPANION_ORIGIN}/ocade-jarvis?connect=${this.identity.deviceId}`, fingerprint: this.identity.fingerprint }
  }

  async poll(): Promise<ComputerConnection> {
    const reply = await this.request('/api/jarvis/device', { results: [], capabilities: {}, running: [] })
    const unavailable = { busy: false, task: null }

    if (reply.status === 202) { return { state: 'pending', ...unavailable } }

    if (reply.status === 401) { return { state: 'revoked', ...unavailable } }

    if (reply.status === 410) { return { state: 'expired', ...unavailable } }

    if (reply.status !== 200 || reply.body.protocol !== 1 || reply.body.deviceId !== this.identity.deviceId ||
        typeof reply.body.busy !== 'boolean' || !Array.isArray(reply.body.commands)) {
      throw new CompanionError('OCADE could not verify the computer connection.')
    }

    // Receiving a command cannot grant permission. No remote action is executed by this phase.
    if (reply.body.commands.length > 0) {
      throw new CompanionError('Remote actions are not enabled in this Companion build.')
    }

    const task = reply.body.task

    const title = task && typeof task === 'object' && 'title' in task && typeof task.title === 'string'
      ? task.title.slice(0, 200) : null

    return { state: 'connected', busy: reply.body.busy, task: title }
  }

  async control(control: Control): Promise<void> {
    const reply = await this.request('/api/jarvis/device', { results: [], capabilities: {}, [control]: true })

    if (reply.status !== 200 || reply.body.deviceId !== this.identity.deviceId) {
      throw new CompanionError('OCADE could not confirm the task control. Check the website before continuing.')
    }
  }

  async disconnect(): Promise<boolean> {
    try {
      const reply = await this.request('/api/jarvis/device', { results: [], forget: true })

      return reply.status === 200 || reply.status === 401
    } catch {
      return false
    } finally {
      this.close()
      this.identity.remove()
    }
  }

  close(): void {
    this.closed = true
    this.active?.abort()
  }

  private request(requestPath: string, payload: Record<string, unknown>): Promise<BrokerResponse> {
    const pending = this.tail.then(async () => {
      if (this.closed) {
        throw new CompanionError('This computer connection is closed.')
      }

      const body = JSON.stringify(payload)
      const abort = new AbortController()
      this.active = abort
      const timeout = setTimeout(() => abort.abort(), 10_000)

      try {
        const response = await this.transport(`${COMPANION_ORIGIN}${requestPath}`, {
          method: 'POST', headers: this.identity.headers(requestPath, body), body,
          redirect: 'error', signal: abort.signal
        })

        return { status: response.status, body: await readResponse(response) }
      } finally {
        clearTimeout(timeout)
        this.active = null
      }
    })

    // A failed request must not poison later controls, while the original caller still receives its error.
    this.tail = pending.then(() => undefined, () => undefined)

    return pending
  }
}
