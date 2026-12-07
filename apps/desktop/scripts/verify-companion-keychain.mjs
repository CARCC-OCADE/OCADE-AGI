/** Runs real OS encryption across fresh Electron processes; never uploads identity files. */
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'

import electron from 'electron'
import { build } from 'esbuild'

function temporaryMacKeychain(root) {
  const security = (...args) => execFileSync('/usr/bin/security', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const paths = text => [...text.matchAll(/"([^"]+)"/g)].map(match => match[1])
  const previous = paths(security('list-keychains', '-d', 'user'))
  const previousDefault = paths(security('default-keychain', '-d', 'user'))[0]
  if (!previous.length || !previousDefault) throw new Error('Keychain configuration could not be preserved')
  const keychain = path.join(root, 'native-verification.keychain-db')
  const restore = () => {
    let failed = false
    for (const args of [
      ['default-keychain', '-d', 'user', '-s', previousDefault],
      ['list-keychains', '-d', 'user', '-s', ...previous],
      ['delete-keychain', keychain]
    ]) {
      try { security(...args) } catch { failed = true }
    }
    if (failed) throw new Error('Temporary keychain cleanup failed')
  }
  const password = randomBytes(32).toString('hex')
  try {
    security('create-keychain', '-p', password, keychain)
    security('unlock-keychain', '-p', password, keychain)
    security('set-keychain-settings', '-lut', '600', keychain)
    security('list-keychains', '-d', 'user', '-s', keychain, ...previous)
    security('default-keychain', '-d', 'user', '-s', keychain)
    // Authorize only the locked Electron binary to read this disposable test item.
    security('add-generic-password', '-a', 'OCADE Companion Verification', '-s', 'OCADE Companion Verification Safe Storage',
      '-w', randomBytes(32).toString('base64'), '-T', electron, keychain)
  } catch {
    restore()
    throw new Error('Temporary native keychain setup failed')
  }
  return restore
}

function runPhase(entry, phase, root) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.NODE_OPTIONS
    const child = spawn(electron, [entry, phase, root, '--disable-gpu'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), 120_000)
    child.stdout.on('data', data => { stdout = (stdout + data).slice(-65_536) })
    child.stderr.on('data', data => { stderr = (stderr + data).slice(-65_536) })
    child.once('error', error => { clearTimeout(timer); reject(error) })
    child.once('close', code => {
      clearTimeout(timer)
      if (code !== 0) {
        const checkpoints = stdout.split('\n').map(line => { try { return JSON.parse(line) } catch { return null } })
          .filter(value => value?.phase === phase && ['identity-create', 'device-register', 'sign', 'inspect-acl'].includes(value?.checkpoint))
        console.error(`Native keychain last checkpoint: ${checkpoints.at(-1)?.checkpoint ?? 'startup'}`)
        console.error(stderr)
        reject(new Error(`Native keychain phase ${phase} failed`))
        return
      }
      try {
        const result = stdout.split('\n').filter(Boolean).map(line => {
          try { return JSON.parse(line) } catch { return null }
        }).find(value => value?.phase === phase && value?.passed === true)
        if (!result) throw new Error('Native keychain receipt missing')
        resolve({ phase, backend: result.backend, passed: true })
      } catch (error) { reject(error) }
    })
  })
}

const { values } = parseArgs({ options: { output: { type: 'string' }, 'expected-platform': { type: 'string' }, 'expected-arch': { type: 'string' } } })
if (!values.output) throw new Error('--output is required')
if (process.env.CI !== 'true') throw new Error('Run native keychain verification on a disposable CI host')
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ocade-native-keychain-'))
const receipt = { platform: process.platform, architecture: process.arch, checkedAt: new Date().toISOString(), passed: false, phases: [] }
let restoreKeychain
let stage = 'host'

try {
  if (values['expected-platform'] !== process.platform || values['expected-arch'] !== process.arch) throw new Error('Native host mismatch')
  await fs.chmod(root, 0o700)
  stage = 'keychain-setup'
  if (process.platform === 'darwin') restoreKeychain = temporaryMacKeychain(root)
  stage = 'build-fixture'
  const entry = path.join(root, 'keychain-fixture.cjs')
  await build({ entryPoints: [path.resolve(import.meta.dirname, '../electron/companion/fixtures/native-keychain.ts')],
    bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: entry, logLevel: 'silent' })
  for (const phase of ['create', 'restore', 'revoke']) {
    stage = phase
    receipt.phases.push(await runPhase(entry, phase, root))
  }
  receipt.passed = true
} catch {
  // Do not echo command errors: native setup commands carry disposable passwords.
  receipt.failure = stage
  console.error(`Native keychain verification failed at ${stage}`)
  process.exitCode = 1
} finally {
  if (restoreKeychain) {
    try { restoreKeychain() } catch {
      receipt.passed = false
      process.exitCode = 1
      console.error('Native keychain cleanup failed')
    }
  }
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  await fs.mkdir(path.dirname(values.output), { recursive: true })
  await fs.writeFile(values.output, `${JSON.stringify(receipt, null, 2)}\n`)
}
