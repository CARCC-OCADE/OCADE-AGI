import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject, randomUUID, sign } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { writePrivateFileExclusiveSync } from '../private-files'

import { CompanionError } from './error'

export interface DeviceCipher {
  isEncryptionAvailable(): boolean
  encryptString(value: string): Buffer
  decryptString(value: Buffer): string
  getSelectedStorageBackend?(): string
}

interface IdentityRecord {
  readonly version: 1
  readonly deviceId: string | null
  readonly publicKey: string
  readonly encryptedPrivateKey: string
  readonly lastTimestamp: number
}

export function isDeviceId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function readRecordText(file: string): string {
  // Read through one descriptor so the type/size checks and the read see the same file.
  let fd: number

  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw error
    }

    throw new CompanionError('The Companion identity file is not valid.')
  }

  try {
    const stat = fs.fstatSync(fd)
    const link = fs.lstatSync(file)

    if (!stat.isFile() || link.isSymbolicLink() || link.ino !== stat.ino || link.dev !== stat.dev || stat.size > 32_768) {
      throw new CompanionError('The Companion identity file is not valid.')
    }

    return fs.readFileSync(fd, 'utf8')
  } finally {
    fs.closeSync(fd)
  }
}

function readRecord(file: string): IdentityRecord {
  const value = JSON.parse(readRecordText(file))

  if (value?.version !== 1 || !(value.deviceId === null || isDeviceId(value.deviceId)) ||
      typeof value.publicKey !== 'string' || !/^[A-Za-z0-9_-]{80,200}$/.test(value.publicKey) ||
      typeof value.encryptedPrivateKey !== 'string' || value.encryptedPrivateKey.length > 24_000 ||
      !Number.isSafeInteger(value.lastTimestamp) || value.lastTimestamp < 0) {
    throw new CompanionError('The Companion identity file is not valid.')
  }

  return value
}

function requireCipher(cipher: DeviceCipher): void {
  const backend = process.platform === 'linux' ? cipher.getSelectedStorageBackend?.() : null

  if (!cipher.isEncryptionAvailable() || process.platform === 'linux' && (!backend || backend === 'basic_text' || backend === 'unknown')) {
    throw new CompanionError('An operating-system keyring is required to connect this computer securely.')
  }
}

/** One account-bound device key; only its public half ever leaves the computer. */
export class CompanionIdentity {
  private constructor(
    private readonly file: string,
    private record: IdentityRecord,
    private privateKey: KeyObject | null
  ) {}

  static open(file: string, cipher: DeviceCipher): CompanionIdentity | null {
    let record: IdentityRecord

    try {
      record = readRecord(file)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null
      }

      throw error
    }

    requireCipher(cipher)

    const privateKey = createPrivateKey({
      key: Buffer.from(cipher.decryptString(Buffer.from(record.encryptedPrivateKey, 'base64')), 'base64'),
      format: 'der', type: 'pkcs8'
    })

    const publicKey = createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).toString('base64url')

    if (publicKey !== record.publicKey) {
      throw new CompanionError('The Companion key does not match its saved identity.')
    }

    return new CompanionIdentity(file, record, privateKey)
  }

  static create(file: string, cipher: DeviceCipher): CompanionIdentity {
    requireCipher(cipher)

    if (fs.existsSync(file)) {
      throw new CompanionError('Disconnect the existing Companion identity before pairing again.')
    }

    const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const privateBytes = keys.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64')

    const identity = new CompanionIdentity(file, {
      version: 1, deviceId: null,
      publicKey: keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'),
      encryptedPrivateKey: cipher.encryptString(privateBytes).toString('base64'), lastTimestamp: 0
    }, keys.privateKey)

    identity.save()

    return identity
  }

  get deviceId(): string | null { return this.record.deviceId }
  get publicKey(): string { return this.record.publicKey }
  get fingerprint(): string {
    return createHash('sha256').update(this.publicKey).digest('hex').slice(0, 16).toUpperCase().match(/.{4}/g)!.join('-')
  }

  setDeviceId(deviceId: string): void {
    if (!isDeviceId(deviceId)) {
      throw new CompanionError('OCADE returned an invalid computer identity.')
    }

    this.save({ ...this.record, deviceId })
  }

  /** Persist before sending: a restart or a backward clock must not replay an accepted timestamp. */
  headers(requestPath: string, body: string): Record<string, string> {
    const timestamp = Math.max(Date.now(), this.record.lastTimestamp + 1)
    this.save({ ...this.record, lastTimestamp: timestamp })
    const device = this.deviceId ?? '-'

    const text = ['OCADE-DEVICE-1', '1', 'POST', requestPath, device, String(timestamp),
      createHash('sha256').update(body).digest('hex')].join('\n')

    const signature = sign('sha256', Buffer.from(text), { key: this.privateKey, dsaEncoding: 'ieee-p1363' })

    return {
      'content-type': 'application/json', 'x-ocade-protocol': '1', 'x-ocade-device': device,
      'x-ocade-timestamp': String(timestamp), 'x-ocade-signature': signature.toString('base64url')
    }
  }

  remove(): void {
    this.privateKey = null
    fs.rmSync(this.file, { force: true })
  }

  private save(next: IdentityRecord = this.record): void {
    if (!this.privateKey) {
      throw new CompanionError('This computer identity has been disconnected.')
    }

    const temporary = `${this.file}.${randomUUID()}.tmp`
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 })

    try {
      writePrivateFileExclusiveSync(temporary, JSON.stringify(next), 'utf8')
      fs.renameSync(temporary, this.file)
      this.record = next
    } finally {
      fs.rmSync(temporary, { force: true })
    }
  }
}
