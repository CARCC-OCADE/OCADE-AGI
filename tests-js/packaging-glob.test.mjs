import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from 'vitest'

// Exercise the dependencies through their actual consumers, including pnpm's patches.
const desktop = createRequire(new URL('../apps/desktop/package.json', import.meta.url))
const builder = createRequire(desktop.resolve('electron-builder'))
const appBuilder = createRequire(builder.resolve('app-builder-lib'))
const installer = createRequire(appBuilder.resolve('electron-winstaller'))
const temp = createRequire(installer.resolve('temp'))
const tests = createRequire(import.meta.url)
const windows = createRequire(tests.resolve('get-windows'))
const preGyp = createRequire(windows.resolve('@mapbox/node-pre-gyp'))

for (const [name, remove] of [['installer cleanup', temp('rimraf')], ['native cleanup', preGyp('rimraf')]]) {
  test(`${name} removes async and sync globs while preserving unrelated files`, async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ocade-glob-'))
    try {
      for (const file of ['first.txt', 'second.txt', 'keep.json', 'literal[1]']) {
        await writeFile(path.join(root, file), file)
      }
      await promisify(remove)(path.join(root, '*.txt'))
      expect(existsSync(path.join(root, 'first.txt'))).toBe(false)
      expect(existsSync(path.join(root, 'second.txt'))).toBe(false)
      expect(await readFile(path.join(root, 'keep.json'), 'utf8')).toBe('keep.json')
      // A literal name wins over glob expansion, even when it contains metacharacters.
      remove.sync(path.join(root, 'literal[1]'))
      expect(existsSync(path.join(root, 'literal[1]'))).toBe(false)
      await writeFile(path.join(root, 'third.txt'), 'sync')
      remove.sync(path.join(root, '*.txt'))
      expect(existsSync(path.join(root, 'third.txt'))).toBe(false)
      expect(existsSync(path.join(root, 'keep.json'))).toBe(true)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
}

test('the Windows installer ASAR preserves nested and hidden payload bytes', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ocade-asar-'))
  try {
    const source = path.join(root, 'payload')
    await mkdir(path.join(source, 'nested'), { recursive: true })
    await writeFile(path.join(source, 'nested', 'a b.txt'), 'packaged bytes')
    await writeFile(path.join(source, '.hidden'), 'hidden bytes')
    const archive = path.join(root, 'payload.asar')
    const asar = installer('@electron/asar')
    await asar.createPackage(source, archive)
    expect(asar.extractFile(archive, 'nested/a b.txt').toString()).toBe('packaged bytes')
    expect(asar.extractFile(archive, '.hidden').toString()).toBe('hidden bytes')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
