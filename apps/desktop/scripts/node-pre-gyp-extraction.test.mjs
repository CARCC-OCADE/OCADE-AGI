import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { test } from 'vitest'

const require = createRequire(import.meta.url)
const nativeRequire = createRequire(require.resolve('get-windows'))
const installer = nativeRequire.resolve('@mapbox/node-pre-gyp/bin/node-pre-gyp')
const archiveRequire = createRequire(installer)
const tar = archiveRequire('tar')

test.each([
  { corrupt: false, name: 'completes native archive extraction before reporting success' },
  { corrupt: true, name: 'rejects a corrupt native archive without reporting success' }
])('$name', async ({ corrupt }) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'native-archive-')))
  try {
    const payload = Buffer.from('native archive fixture; not an executable\n')
    fs.mkdirSync(path.join(root, 'package'))
    fs.writeFileSync(path.join(root, 'package', 'fixture.node'), payload)
    await tar.create({ cwd: root, file: path.join(root, 'payload.tgz'), gzip: true }, ['package'])
    if (corrupt) fs.writeFileSync(path.join(root, 'payload.tgz'), 'invalid archive')
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
      name: 'native-archive-fixture', version: '1.0.0', main: 'index.js',
      binary: {
        module_name: 'fixture', module_path: 'binding', package_name: 'payload.tgz',
        host: 'file://./'
      }
    }))
    const result = spawnSync(process.execPath,
      [installer, 'install', '--fallback-to-build=false'],
      { cwd: root, encoding: 'utf8', timeout: 15000 })
    if (corrupt) {
      assert.notEqual(result.status, 0, result.stdout + result.stderr)
      assert.equal(fs.existsSync(path.join(root, 'binding', 'fixture.node')), false)
    } else {
      assert.equal(result.status, 0, result.stdout + result.stderr)
      assert.deepEqual(fs.readFileSync(path.join(root, 'binding', 'fixture.node')), payload)
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
