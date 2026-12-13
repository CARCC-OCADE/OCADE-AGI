/**
 * Install detection on a real macOS host.
 *
 * The Applications move guard and the bundled CLI provisioner classify the running bundle from
 * filesystem facts: a read-only mount, a writable folder, the user's Downloads and Desktop folders,
 * and the bundle's Info.plist version. mac-applications-guard.test.ts covers the decision logic with
 * an injected platform; these tests pin the native behaviour that logic depends on, using real
 * access(2) checks, a real mounted disk image and a real plist. They run only on macOS.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { classifyMacBundleLocation, readBundleShortVersion } from './mac-applications-guard'
import { ephemeralMacBundleLocation, resolveMacAppBundle } from './mac-bundle-location'

function writeBundle(bundle: string, shortVersion?: string): void {
  fs.mkdirSync(path.join(bundle, 'Contents', 'MacOS'), { recursive: true })
  fs.writeFileSync(path.join(bundle, 'Contents', 'MacOS', 'OCADE'), '')

  if (shortVersion) {
    fs.writeFileSync(
      path.join(bundle, 'Contents', 'Info.plist'),
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<plist version="1.0"><dict>\n' +
        '  <key>CFBundleShortVersionString</key>\n' +
        `  <string>${shortVersion}</string>\n` +
        '</dict></plist>\n'
    )
  }
}

describe.runIf(process.platform === 'darwin')('macOS install detection on a real host', () => {
  let root: string
  let mountPoint: string | undefined

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocade-mac-install-'))
  })

  afterAll(() => {
    if (mountPoint) {
      execFileSync('hdiutil', ['detach', '-force', mountPoint], { stdio: 'ignore' })
    }

    fs.rmSync(root, { recursive: true, force: true })
  })

  it('resolves the bundle from a real executable path and reads its version from a real Info.plist', () => {
    const bundle = path.join(root, 'Version', 'OCADE.app')
    writeBundle(bundle, '1.2.3')

    expect(resolveMacAppBundle(path.join(bundle, 'Contents', 'MacOS', 'OCADE'), 'darwin')).toBe(bundle)
    expect(readBundleShortVersion(bundle)).toBe('1.2.3')
  })

  it('does not treat a writable folder as ephemeral', () => {
    const bundle = path.join(root, 'Writable', 'OCADE.app')
    writeBundle(bundle)

    expect(ephemeralMacBundleLocation(bundle)).toBeNull()
  })

  it('classifies real Downloads and Desktop folders and ignores a sibling folder that only shares the prefix', () => {
    const home = path.join(root, 'home')
    const downloads = path.join(home, 'Downloads', 'OCADE.app')
    const desktop = path.join(home, 'Desktop', 'OCADE.app')
    const sibling = path.join(home, 'Downloads-archive', 'OCADE.app')

    for (const bundle of [downloads, desktop, sibling]) {
      writeBundle(bundle)
    }

    expect(classifyMacBundleLocation(downloads, { homeDir: home })).toBe('downloads-folder')
    expect(classifyMacBundleLocation(desktop, { homeDir: home })).toBe('desktop-folder')
    expect(classifyMacBundleLocation(sibling, { homeDir: home })).toBeNull()
  })

  it('reports an app on a mounted read-only disk image as a read-only volume', () => {
    const source = path.join(root, 'dmg-source')
    writeBundle(path.join(source, 'OCADE.app'))

    const image = path.join(root, 'OCADE.dmg')
    execFileSync('hdiutil', ['create', '-quiet', '-srcfolder', source, '-ov', '-format', 'UDRO', image])

    const mount = path.join(root, 'mounted')
    execFileSync('hdiutil', [
      'attach', '-quiet', '-nobrowse', '-noautoopen', '-noverify', '-readonly', '-mountpoint', mount, image
    ])
    mountPoint = mount

    const bundle = path.join(mount, 'OCADE.app')

    expect(ephemeralMacBundleLocation(bundle)).toBe('read-only-volume')
    expect(classifyMacBundleLocation(bundle, { homeDir: path.join(root, 'home') })).toBe('read-only-volume')
  })
})
