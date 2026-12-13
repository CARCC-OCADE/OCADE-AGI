import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { expect, test } from 'vitest'

import { readRunMode, shouldQuitAfterTask, writeRunMode } from './run-mode'

const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'run-mode-')), 'run-mode.json')

test('the mode defaults to always-on and survives a restart', () => {
  const target = file()
  expect(readRunMode(target)).toBe('always-on')
  writeRunMode(target, 'per-task')
  expect(readRunMode(target)).toBe('per-task')
})

test('a corrupt or foreign preference never blocks startup', () => {
  const target = file()
  fs.writeFileSync(target, '{"mode":"root"}')
  expect(readRunMode(target)).toBe('always-on')
  fs.writeFileSync(target, 'not json')
  expect(readRunMode(target)).toBe('always-on')
})

test('only per-task mode leaves the tray, and only when a task has just finished', () => {
  expect(shouldQuitAfterTask('per-task', true, false)).toBe(true)
  expect(shouldQuitAfterTask('per-task', false, false)).toBe(false)
  expect(shouldQuitAfterTask('per-task', true, true)).toBe(false)
  expect(shouldQuitAfterTask('always-on', true, false)).toBe(false)
})
