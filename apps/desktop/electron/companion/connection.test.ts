import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, webcrypto } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, expect, test } from 'vitest'

import { CompanionClient } from './client'
import { CompanionError } from './error'
import { CompanionIdentity, type DeviceCipher } from './identity'

class TestKeystore implements DeviceCipher {
  readonly plaintexts: string[] = []
  private readonly key = randomBytes(32)
  isEncryptionAvailable(): boolean { return true }
  getSelectedStorageBackend(): string { return 'gnome_libsecret' }
  encryptString(value: string): Buffer {
    this.plaintexts.push(value)
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    const ciphertext = Buffer.concat([cipher.update(value), cipher.final()])

    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext])
  }
  decryptString(value: Buffer): string {
    const cipher = createDecipheriv('aes-256-gcm', this.key, value.subarray(0, 12))
    cipher.setAuthTag(value.subarray(12, 28))

    return Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString('utf8')
  }
}

const roots: string[] = []

function identityPath(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocade-companion-'))
  roots.push(root)

  return path.join(root, 'identity.json')
}

afterEach(() => {
  for (const root of roots.splice(0)) { fs.rmSync(root, { recursive: true, force: true }) }
})

/** An independent verifier of the deployed Worker wire contract, not the client's signing helper. */
function broker() {
  const id = randomUUID()
  let publicKey: string
  let approved = false
  let lastTimestamp = 0
  let commands: unknown[] = []
  const bodies: Record<string, unknown>[] = []

  const transport: typeof fetch = async (input, init) => {
    const request = new Request(input, init)
    expect(new URL(request.url).origin).toBe('https://ocade.in')
    expect(init?.redirect).toBe('error')
    const text = await request.text()
    const body = JSON.parse(text)
    bodies.push(body)
    const enrolling = new URL(request.url).pathname === '/api/jarvis/enroll'

    if (enrolling) { publicKey = body.publicKey }

    const timestamp = Number(request.headers.get('x-ocade-timestamp'))
    expect(timestamp).toBeGreaterThan(lastTimestamp)
    lastTimestamp = timestamp
    expect(request.headers.get('x-ocade-device')).toBe(enrolling ? '-' : id)
    expect(request.headers.get('x-ocade-protocol')).toBe('1')

    const key = await webcrypto.subtle.importKey('spki', Buffer.from(publicKey, 'base64url'),
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])

    const message = ['OCADE-DEVICE-1', '1', 'POST', new URL(request.url).pathname, enrolling ? '-' : id,
      String(timestamp), createHash('sha256').update(text).digest('hex')].join('\n')

    expect(await webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key,
      Buffer.from(request.headers.get('x-ocade-signature')!, 'base64url'), Buffer.from(message))).toBe(true)

    if (enrolling) {
      const fingerprint = createHash('sha256').update(publicKey).digest('hex').slice(0, 16).toUpperCase().match(/.{4}/g)!.join('-')

      return Response.json({ deviceId: id, fingerprint, approve: 'https://untrusted.example/ignored' })
    }

    if (!approved) { return Response.json({ error: 'awaiting_approval' }, { status: 202 }) }

    return Response.json({ deviceId: id, protocol: 1, busy: false, task: null, commands })
  }

  return { transport, bodies, approve: () => { approved = true }, commands: (value: unknown[]) => { commands = value } }
}

test('pairs with a signed public key, waits for approval, and reconnects using only encrypted local identity', async () => {
  const file = identityPath()
  const cipher = new TestKeystore()
  const server = broker()
  const identity = CompanionIdentity.create(file, cipher)
  const client = new CompanionClient(identity, server.transport)
  const offer = await client.enroll('Test computer', process.platform, '0.0.0')
  expect(new URL(offer.url).origin).toBe('https://ocade.in')
  expect(new URL(offer.url).searchParams.get('connect')).toBe(identity.deviceId)
  expect((await client.poll()).state).toBe('pending')
  expect(server.bodies[0]).not.toHaveProperty('privateKey')
  const saved = fs.readFileSync(file, 'utf8')

  for (const plaintext of cipher.plaintexts) { expect(saved).not.toContain(plaintext) }

  client.close()
  server.approve()
  const reopened = CompanionIdentity.open(file, cipher)!
  expect(reopened.fingerprint).toBe(offer.fingerprint)
  const restored = new CompanionClient(reopened, server.transport)
  expect((await restored.poll()).state).toBe('connected')
  expect(server.bodies.at(-1)).toMatchObject({ capabilities: {}, results: [], running: [] })
  expect(await restored.disconnect()).toBe(true)
  expect(fs.existsSync(file)).toBe(false)
  await expect(new CompanionClient(reopened, server.transport).poll()).rejects.toBeInstanceOf(CompanionError)
  expect(fs.existsSync(file)).toBe(false)
})

test('a broker response cannot grant local execution authority', async () => {
  const file = identityPath()
  const marker = path.join(path.dirname(file), 'must-not-exist')
  const server = broker()
  const identity = CompanionIdentity.create(file, new TestKeystore())
  const client = new CompanionClient(identity, server.transport)
  await client.enroll('Test computer', process.platform, '0.0.0')
  server.approve()
  server.commands([{ id: randomUUID(), action: { action: 'run', command: `touch ${marker}` }, confirmed: true }])
  await expect(client.poll()).rejects.toBeInstanceOf(CompanionError)
  expect(fs.existsSync(marker)).toBe(false)
  client.close()
})

test('disconnecting while offline destroys local access and reports unconfirmed remote revocation', async () => {
  const file = identityPath()
  const server = broker()
  let online = true

  const transport: typeof fetch = (input, init) => {
    if (!online) { return Promise.reject(new Error('Offline')) }

    return server.transport(input, init)
  }

  const identity = CompanionIdentity.create(file, new TestKeystore())
  const client = new CompanionClient(identity, transport)
  await client.enroll('Test computer', process.platform, '0.0.0')
  online = false
  expect(await client.disconnect()).toBe(false)
  expect(fs.existsSync(file)).toBe(false)
  await expect(client.poll()).rejects.toThrow(/closed/)
  expect(() => identity.headers('/api/jarvis/device', '{}')).toThrow(/disconnected/)
  expect(fs.existsSync(file)).toBe(false)
})

test.runIf(process.platform === 'linux')('refuses the insecure Linux password-store fallback before creating a key file', () => {
  const file = identityPath()
  const cipher = new TestKeystore()
  cipher.getSelectedStorageBackend = () => 'basic_text'
  expect(() => CompanionIdentity.create(file, cipher)).toThrow(/keyring/)
  expect(fs.existsSync(file)).toBe(false)
})

test('opening an absent identity yields none, and a symlinked identity file is refused', () => {
  const file = identityPath()
  const cipher = new TestKeystore()
  expect(CompanionIdentity.open(file, cipher)).toBeNull()

  CompanionIdentity.create(file, cipher)
  const link = `${file}.link`
  fs.symlinkSync(file, link)
  expect(() => CompanionIdentity.open(link, cipher)).toThrow(/not valid|ELOOP/)
  expect(CompanionIdentity.open(file, cipher)).not.toBeNull()
})
