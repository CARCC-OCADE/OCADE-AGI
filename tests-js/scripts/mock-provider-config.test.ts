import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { expect, test } from 'vitest'

import { writeEnvFile, writeMockProviderConfig } from './mock-provider-config'

test('a named mock provider resolves the key stored in its own home rather than another provider key', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocade-mock-key-owner-'))
  const home = path.join(root, 'profile')
  const repo = path.resolve(import.meta.dirname, '../..')
  const python = process.env.OCADE_PYTHON
  expect(python, 'The real provider contract needs the selected OCADE test interpreter').toBeTruthy()

  try {
    writeMockProviderConfig(home, 'http://127.0.0.1:54321')
    writeEnvFile(home, 'e2e-profile-key')

    const result = spawnSync(python!, ['-c', [
      'from ocade_cli.env_loader import load_ocade_dotenv',
      'load_ocade_dotenv()',
      'from ocade_cli.runtime_provider import resolve_runtime_provider',
      'resolved = resolve_runtime_provider(requested="custom:Mock", target_model="mock-model")',
      'assert resolved["api_key"] == "e2e-profile-key"',
      'assert resolved["base_url"] == "http://127.0.0.1:54321/v1"',
      'print("key-bound")'
    ].join('\n')], {
      cwd: repo, encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
        HOME: root, OCADE_HOME: home, PYTHONPATH: repo,
        OCADE_DISABLE_LAZY_INSTALLS: '1', OPENAI_API_KEY: 'different-provider-key'
      }
    })

    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe('key-bound')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
