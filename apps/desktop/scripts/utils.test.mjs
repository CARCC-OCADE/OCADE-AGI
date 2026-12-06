import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'vitest'

test('entry detection follows a native symlink without treating imports as execution', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-script-entry-')))

  try {
    const script = path.join(root, 'entry.mjs')
    const alias = path.join(root, 'alias.mjs')
    const helper = pathToFileURL(path.resolve(import.meta.dirname, 'utils.mjs')).href
    fs.writeFileSync(script, `import { isMain } from ${JSON.stringify(helper)}; if (isMain(import.meta.url)) console.log('entry');`)
    fs.symlinkSync(script, alias, 'file')
    for (const entry of [script, alias]) {
      const result = spawnSync(process.execPath, [entry], { encoding: 'utf8', timeout: 10_000 })
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stdout.trim(), 'entry')
    }
    const imported = spawnSync(process.execPath, ['--input-type=module', '-e', `import ${JSON.stringify(pathToFileURL(script).href)}`],
      { encoding: 'utf8', timeout: 10_000 })
    assert.equal(imported.status, 0, imported.stderr)
    assert.equal(imported.stdout, '')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
