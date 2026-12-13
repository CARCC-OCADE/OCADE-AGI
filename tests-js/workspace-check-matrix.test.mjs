import assert from 'node:assert/strict'

import { test } from 'vitest'

import { matrixUnits } from '../.github/scripts/run-workspace-checks.mjs'

test('a hosted plan preserves every check and partitions only the desktop UI test corpus', () => {
  const units = [
    { pkg: 'apps/desktop', script: 'check:test:ui' },
    { pkg: 'apps/desktop', script: 'check:lint' },
    { pkg: 'web', script: 'check' },
    { pkg: 'future-workspace', script: 'check:test:ui' },
  ]
  const plan = matrixUnits(units, 3).include
  for (const unit of units) {
    const executions = plan.filter(entry => entry.pkg === unit.pkg && entry.script === unit.script)
    const shards = executions.map(entry => entry.shard)
    assert.deepEqual(shards, unit === units[0] ? ['1/3', '2/3', '3/3'] : [''])
  }
  assert.equal(new Set(plan.map(entry => JSON.stringify(entry))).size, plan.length)
})

test('empty plans and invalid shard counts refuse to manufacture a successful empty check', () => {
  assert.throws(() => matrixUnits([]))
  for (const count of [0, -1, 1.5, NaN]) {
    assert.throws(() => matrixUnits([{ pkg: 'web', script: 'check' }], count))
  }
})
