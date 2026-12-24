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

export const MOBILE_PLATFORMS = new Set(['android', 'ios'])

/** Safari's engine, on a Mac, iPhone or iPad. Only for its own ways that no feature check can see. */
export const SAFARI = /^(?!.*(chrom|android)).*safari/i.test(globalThis.navigator?.userAgent || '')

/** The pressed key as printed on the keycap: a Mac's Option key turns letters and digits into symbols (Option+1 is ¡). */
export const keycap = e => (e.altKey && /^(Key.|Digit\d)$/.test(e.code) && /^(Dead|[^\x00-\x7f])$/.test(e.key) ? e.code.at(-1).toLowerCase() : e.key)
