import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, test } from 'vitest'

import { normalizeRegistry } from './connection-registry'
import { createGatewayConnectionsStore } from './gateway-connections-store'
import { writeSecretFileAtomic } from './hardening'
import { writePrivateFileExclusiveSync } from './private-files'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

function scratch(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocade-credential-acl-'))
  roots.push(root)

  return root
}

function assertPrivate(file: string): void {
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(file).mode & 0o777, 0o600)

    return
  }

  const script = `
$ErrorActionPreference = 'Stop'
$acl = [IO.File]::GetAccessControl($env:PRIVATE_FILE_UNDER_TEST)
$allowed = @([Security.Principal.WindowsIdentity]::GetCurrent().User.Value, 'S-1-5-18', 'S-1-5-32-544')
$unsafe = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) | Where-Object {
  $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -notin $allowed -and ([int]$_.FileSystemRights -band 7) -ne 0
})
[Console]::Write(($acl.AreAccessRulesProtected -and $unsafe.Count -eq 0 -and $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -in $allowed))
`

  const result = execFileSync(
    path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { env: { ...process.env, PRIVATE_FILE_UNDER_TEST: file }, windowsHide: true, timeout: 10_000, encoding: 'utf8' }
  )

  assert.equal(
    result.trim(),
    'True',
    'credential file requires a protected native ACL with no other-account data access'
  )
}

test('atomic credential writes preserve exact bytes under private native permissions', () => {
  const file = path.join(scratch(), 'connection.json')
  const bytes = Buffer.from([0, 10, 13, 26, 195, 169, 255])
  writeSecretFileAtomic(file, bytes)
  assert.deepEqual(fs.readFileSync(file), bytes)
  assertPrivate(file)
})

test('the shared gateway registry is private after native migration', () => {
  const root = scratch()
  const userData = path.join(root, 'userData')
  fs.mkdirSync(userData)
  const store = createGatewayConnectionsStore({
    root,
    userData,
    legacyRegistry: () => normalizeRegistry({ version: 2, connections: [] }),
    decrypt: () => ''
  })
  store.read()
  assertPrivate(store.file)
})

test('exclusive private creation preserves existing bytes and never follows a planted link', () => {
  const root = scratch()
  const file = path.join(root, 'existing')
  fs.writeFileSync(file, 'original')
  assert.throws(() => writePrivateFileExclusiveSync(file, 'replacement'))
  assert.equal(fs.readFileSync(file, 'utf8'), 'original')
  const link = path.join(root, 'planted')
  fs.symlinkSync(file, link, 'file')
  assert.throws(() => writePrivateFileExclusiveSync(link, 'replacement'))
  assert.equal(fs.readFileSync(file, 'utf8'), 'original')
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true)
})
