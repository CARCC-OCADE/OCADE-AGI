import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

// FileStream receives the protected descriptor at CREATE_NEW, before stdin bytes
// are copied. Tightening an inherited ACL after creation leaves a read-handle race.
const CREATE_PRIVATE_FILE = `
$ErrorActionPreference = 'Stop'
$user = [Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = [Security.AccessControl.FileSecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
$acl.SetOwner($user)
foreach ($sid in @($user, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))) {
  $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, [Security.AccessControl.FileSystemRights]::FullControl, [Security.AccessControl.AccessControlType]::Allow))
}
$stream = [IO.FileStream]::new($env:_OCADE_PRIVATE_FILE_TARGET, [IO.FileMode]::CreateNew, [Security.AccessControl.FileSystemRights]::Write, [IO.FileShare]::None, 4096, [IO.FileOptions]::None, $acl)
try {
  [Console]::OpenStandardInput().CopyTo($stream)
  $stream.Flush($true)
} finally {
  $stream.Dispose()
}
`

/** Create a new private file; never follow or overwrite an existing path. */
export function writePrivateFileExclusiveSync(
  file: string,
  data: string | NodeJS.ArrayBufferView,
  encoding?: BufferEncoding
): void {
  if (process.platform === 'win32') {
    const bytes =
      typeof data === 'string'
        ? Buffer.from(data, encoding)
        : Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    execFileSync(
      path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(CREATE_PRIVATE_FILE, 'utf16le').toString('base64')
      ],
      {
        env: { ...process.env, _OCADE_PRIVATE_FILE_TARGET: file },
        input: bytes,
        windowsHide: true,
        timeout: 15_000,
        maxBuffer: 64 * 1024,
        stdio: ['pipe', 'pipe', 'pipe']
      }
    )

    return
  }

  const fd = fs.openSync(file, 'wx', 0o600)

  try {
    fs.writeFileSync(fd, data, { encoding })
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}
