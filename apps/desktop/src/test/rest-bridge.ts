import { vi } from 'vitest'

import type { OcadeApiRequest } from '@/global'

/** Install a fake `window.ocadeDesktop.api`, the preload bridge every REST helper sends through. */
export function installRestBridge(answer: (request: OcadeApiRequest) => object) {
  const api = vi.fn(async (request: OcadeApiRequest) => answer(request))

  Object.defineProperty(window, 'ocadeDesktop', { configurable: true, value: { api } })

  return api
}
