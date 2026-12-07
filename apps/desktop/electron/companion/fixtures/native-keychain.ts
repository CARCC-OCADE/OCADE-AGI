/** Native Electron entry for disposable-host keychain verification; never imported by the app. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { app, safeStorage } from 'electron'

import { CompanionIdentity } from '../identity'

interface Witness {
  deviceId: string
  publicKey: string
  timestamp: number
}

const CHECK_WINDOWS_ACL = `
$ErrorActionPreference = 'Stop'
$acl = Get-Acl -LiteralPath $env:KEYCHAIN_FIXTURE_FILE
if (!$acl.AreAccessRulesProtected) { throw 'Identity ACL inherits permissions' }
$allowed = @([Security.Principal.WindowsIdentity]::GetCurrent().User.Value, 'S-1-5-18', 'S-1-5-32-544')
foreach ($rule in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
  $sid = $rule.IdentityReference.Value
  if ($rule.AccessControlType -eq 'Allow' -and $sid -notin $allowed) { throw 'Identity ACL allows another principal' }
}
`

function checkFile(file: string): void {
  const record = fs.readFileSync(file, 'utf8')
  const encrypted = Buffer.from(JSON.parse(record).encryptedPrivateKey, 'base64')
  const plaintext = safeStorage.decryptString(encrypted)
  assert.ok(!record.includes(plaintext), 'Private identity must not be saved as plaintext')

  if (process.platform === 'win32') {
    execFileSync(path.join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(CHECK_WINDOWS_ACL, 'utf16le').toString('base64')],
      { env: { ...process.env, KEYCHAIN_FIXTURE_FILE: file }, windowsHide: true, timeout: 30_000, stdio: 'pipe' })
  } else {
    assert.equal(fs.statSync(file).mode & 0o777, 0o600, 'Private identity must be owner-only')
  }
}

/** Verify with Node's public-key API, independently of the identity's signer. */
function signedWitness(identity: CompanionIdentity): Witness {
  const requestPath = '/api/jarvis/device'
  const body = JSON.stringify({ results: [], capabilities: {}, running: [] })
  const headers = identity.headers(requestPath, body)

  const text = ['OCADE-DEVICE-1', '1', 'POST', requestPath, identity.deviceId,
    headers['x-ocade-timestamp'], createHash('sha256').update(body).digest('hex')].join('\n')

  const key = createPublicKey({ key: Buffer.from(identity.publicKey, 'base64url'), format: 'der', type: 'spki' })
  assert.ok(verify('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' },
    Buffer.from(headers['x-ocade-signature'], 'base64url')), 'Identity must sign the exact request')

  return { deviceId: identity.deviceId!, publicKey: identity.publicKey, timestamp: Number(headers['x-ocade-timestamp']) }
}

async function main(): Promise<void> {
  const [phase, root] = process.argv.slice(2)
  assert.ok(root && path.isAbsolute(root), 'An isolated absolute test directory is required')
  app.setName('OCADE Companion Verification')
  const state = path.join(root, 'electron-state')
  fs.mkdirSync(state, { recursive: true, mode: 0o700 })
  app.setPath('userData', state)
  app.setPath('sessionData', state)

  if (process.platform === 'linux') { app.commandLine.appendSwitch('password-store', 'gnome-libsecret') }
  await app.whenReady()

  assert.ok(safeStorage.isEncryptionAvailable(), 'The native keychain is unavailable')
  const backend = process.platform === 'linux' ? safeStorage.getSelectedStorageBackend() : process.platform
  assert.ok(backend !== 'basic_text' && backend !== 'unknown', 'A real native keychain is required')
  const file = path.join(root, 'identity.json')
  const witnessFile = path.join(root, 'public-witness.json')

  const checkpoint = (name: string) => process.stdout.write(`${JSON.stringify({ phase, checkpoint: name })}\n`)

  const phases: Record<string, () => void> = {
    create() {
      assert.equal(CompanionIdentity.open(file, safeStorage), null)
      checkpoint('identity-create')
      const identity = CompanionIdentity.create(file, safeStorage)
      checkpoint('device-register')
      identity.setDeviceId(randomUUID())
      checkpoint('sign')
      fs.writeFileSync(witnessFile, JSON.stringify(signedWitness(identity)), { mode: 0o600 })
      checkpoint('inspect-acl')
      checkFile(file)
    },
    restore() {
      const previous: Witness = JSON.parse(fs.readFileSync(witnessFile, 'utf8'))
      const identity = CompanionIdentity.open(file, safeStorage)
      assert.ok(identity, 'Identity must survive a fresh Electron process')
      const restored = signedWitness(identity)
      assert.equal(restored.deviceId, previous.deviceId)
      assert.equal(restored.publicKey, previous.publicKey)
      assert.ok(restored.timestamp > previous.timestamp, 'Restart must preserve the replay fence')
      checkpoint('inspect-acl')
      checkFile(file)
    },
    revoke() {
      const identity = CompanionIdentity.open(file, safeStorage)
      assert.ok(identity)
      identity.remove()
      assert.equal(fs.existsSync(file), false)
      assert.throws(() => identity.headers('/api/jarvis/device', '{}'), /disconnected/)
      assert.equal(CompanionIdentity.open(file, safeStorage), null)
    }
  }

  assert.ok(Object.hasOwn(phases, phase), 'Unknown keychain verification phase')
  phases[phase]()
  process.stdout.write(`${JSON.stringify({ phase, backend, passed: true })}\n`, () => app.quit())
}

void main().catch(error => {
  process.stderr.write(`Native keychain verification failed: ${error.message}\n`, () => app.exit(1))
})
