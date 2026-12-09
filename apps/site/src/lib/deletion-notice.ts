/**
 * Carries "deletion scheduled, data removed after <date>" from the account page to the
 * home page across the sign-out. It is kept in sessionStorage, which the browser clears
 * when the tab closes, and it is shown once.
 */

const KEY = "ocade.deletionScheduledFor";

export function rememberDeletionNotice(purgeAfter: Date, storage: Storage | undefined = globalThis.sessionStorage): void {
  storage?.setItem(KEY, purgeAfter.toISOString());
}

/** The readable notice when one is pending. Reading does not clear it; clearDeletionNotice does. */
export function peekDeletionNotice(storage: Storage | undefined = globalThis.sessionStorage): string | null {
  const stored = storage?.getItem(KEY) ?? null;
  if (!stored) return null;
  const date = new Date(stored);
  if (Number.isNaN(date.getTime())) return null;
  return `Your account deletion is scheduled. Your data is removed after ${date.toLocaleString()}.`;
}

export function clearDeletionNotice(storage: Storage | undefined = globalThis.sessionStorage): void {
  storage?.removeItem(KEY);
}
