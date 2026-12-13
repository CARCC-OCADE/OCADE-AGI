/**
 * Client-side back-off for sign-in attempts. Reconstructed from
 * `_ssr/throttle-D92_qpwk.mjs`. Advisory only: the server enforces its own limits.
 */

export interface ThrottleState {
  failures: number;
  lastFailureAt: number;
}

/** Failures that pass without any wait, so an ordinary typo costs nothing. */
const FREE_ATTEMPTS = 2;
const FIRST_DELAY_SECONDS = 1;
const MAX_DELAY_SECONDS = 300;

function emptyThrottle(): ThrottleState {
  return { failures: 0, lastFailureAt: 0 };
}

/** The wait a given number of failures earns. Exported so the UI can explain the wait before it starts. */
export function delayAfter(failures: number): number {
  if (failures <= FREE_ATTEMPTS) return 0;
  const doublings = failures - FREE_ATTEMPTS - 1;
  return Math.min(MAX_DELAY_SECONDS, FIRST_DELAY_SECONDS * 2 ** doublings);
}

/** Seconds still to wait, or 0 when an attempt is allowed.
 *
 * A `lastFailureAt` in the future is treated as "the full wait remains" rather
 * than trusted, so a bad timestamp can never grant free attempts.
 */
export function secondsUntilAllowed(state: ThrottleState, now: number): number {
  const required = delayAfter(state.failures);
  if (required === 0) return 0;
  const elapsed = (now - state.lastFailureAt) / 1000;
  if (!Number.isFinite(elapsed) || elapsed < 0) return required;
  return Math.max(0, Math.ceil(required - elapsed));
}

export function recordFailure(state: ThrottleState, now: number): ThrottleState {
  return { failures: state.failures + 1, lastFailureAt: now };
}

/** A success clears the history. */
export function recordSuccess(): ThrottleState {
  return emptyThrottle();
}

/** What to tell someone who has to wait. Never reveals attempts remaining. */
export function describeWait(seconds: number): string {
  if (seconds <= 0) return "";
  if (seconds === 1) return "Try again in 1 second.";
  if (seconds < 60) return `Try again in ${seconds} seconds.`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? "Try again in about a minute." : `Try again in about ${minutes} minutes.`;
}

/** Keyed by a hash of the identifier, so a shared computer does not hold a readable list of addresses. */
function throttleKey(action: string, identifier: string): string {
  let hash = 0;
  const normalised = identifier.trim().toLowerCase();
  for (let i = 0; i < normalised.length; i++) hash = ((hash << 5) - hash + normalised.charCodeAt(i)) | 0;
  return `ocade:throttle:${action}:${(hash >>> 0).toString(36)}`;
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadThrottle(action: string, identifier: string): ThrottleState {
  const store = storage();
  if (!store) return emptyThrottle();
  try {
    const raw = store.getItem(throttleKey(action, identifier));
    if (!raw) return emptyThrottle();
    const parsed = JSON.parse(raw) as Partial<ThrottleState>;
    return {
      failures:
        typeof parsed.failures === "number" && Number.isFinite(parsed.failures) && parsed.failures > 0
          ? Math.min(64, Math.floor(parsed.failures))
          : 0,
      lastFailureAt:
        typeof parsed.lastFailureAt === "number" && Number.isFinite(parsed.lastFailureAt) ? parsed.lastFailureAt : 0,
    };
  } catch {
    return emptyThrottle();
  }
}

export function saveThrottle(action: string, identifier: string, state: ThrottleState): void {
  const store = storage();
  if (!store) return;
  try {
    if (state.failures === 0) {
      store.removeItem(throttleKey(action, identifier));
      return;
    }
    store.setItem(throttleKey(action, identifier), JSON.stringify(state));
  } catch {
    /* storage is full or disabled: the wait is advisory, so losing it is acceptable */
  }
}
