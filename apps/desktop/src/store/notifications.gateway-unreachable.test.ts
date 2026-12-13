import { beforeEach, expect, test } from 'vitest'

import { BrowserApiError, BrowserNetworkError } from '@/lib/browser-transport'

import { completeDesktopBoot, failDesktopBoot, resumeDesktopBootForRetry } from './boot'
import { $notifications, clearNotifications, notifyError } from './notifications'

beforeEach(() => {
  clearNotifications()
})

// The hosted Webapp answered every loader with 503 while boot had no gateway: each loader stacked
// its own "Failed to load …" toast over the startup screen that already says OCADE is unreachable.
test('an unreachable gateway raises no toast while boot has not reached it', () => {
  resumeDesktopBootForRetry('Starting')
  notifyError(new BrowserApiError(503, '{"error":"OCADE gateway unavailable"}'), 'Failed to load routines')
  failDesktopBoot('OCADE is not reachable from this page.')
  notifyError(new BrowserNetworkError('/api/skills'), 'Skills failed to load')

  expect($notifications.get()).toEqual([])
})

test('the same failure after boot reached a gateway still raises its toast', () => {
  completeDesktopBoot()
  notifyError(new BrowserApiError(503, 'upstream'), 'Failed to load routines')

  expect($notifications.get()[0]?.title).toBe('Failed to load routines')
})

test('other failures during boot still raise their toast', () => {
  resumeDesktopBootForRetry('Starting')
  notifyError(new BrowserApiError(500, 'boom'), 'Failed to load routines')

  expect($notifications.get()).toHaveLength(1)
})
