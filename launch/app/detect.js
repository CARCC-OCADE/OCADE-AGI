// Phone or PC, from the hardware rather than the user agent: "Desktop site" mode on a phone
// changes the user agent but not the touch screen, the missing mouse or the screen size.
// This only picks which features are shown; what a user may control comes from their paired devices.

const VIEW_KEY = 'ocade.view'

/** Returns 'phone' or 'pc'. `env` is injectable for tests. */
export function detectDevice(env = globalThis) {
  const override = env.localStorage?.getItem(VIEW_KEY)
  if (override === 'phone' || override === 'pc') return override
  const media = q => Boolean(env.matchMedia?.(q).matches)
  // Phones and tablets: the main pointer is a finger, no mouse or trackpad is present and nothing can hover.
  const touchOnly = media('(pointer: coarse)') && !media('(any-pointer: fine)') && !media('(any-hover: hover)')
  const touchPoints = env.navigator?.maxTouchPoints ?? 0
  const screen = env.screen ?? { width: 0, height: 0 }
  const shortSide = Math.min(screen.width || Infinity, screen.height || Infinity)
  if (touchOnly && (touchPoints > 0 || shortSide <= 600)) return 'phone'
  // Chromium's own hint, used only when the hardware checks are unavailable.
  if (env.navigator?.userAgentData?.mobile === true && !media('(any-pointer: fine)')) return 'phone'
  return 'pc'
}

export function setViewOverride(value) {
  if (value === 'phone' || value === 'pc') localStorage.setItem(VIEW_KEY, value)
  else localStorage.removeItem(VIEW_KEY)
}

export const MOBILE_PLATFORMS = new Set(['android', 'ios'])

/** The features each kind of device shows; tabs not listed are hidden. */
export const MENUS = {
  phone: ['chat', 'offline', 'remote', 'phone', 'settings'],
  pc: ['chat', 'offline', 'computers', 'tasks', 'settings']
}
