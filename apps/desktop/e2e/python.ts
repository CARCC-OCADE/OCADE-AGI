import path from 'node:path'

import { resolveSourcePython } from '../electron/source-python'

/** Source journeys use the selected PM interpreter, including out-of-tree CI environments. */
export function resolveTestPython(override = process.env.OCADE_DESKTOP_PYTHON ?? process.env.OCADE_PYTHON): string {
  const python = resolveSourcePython(path.resolve(import.meta.dirname, '../../..'), { override })

  if (!python) {
    throw new Error('Set OCADE_PYTHON to the dependency-complete OCADE test interpreter')
  }

  return python
}
