import { safeReturnPath } from "./safe-url";

/**
 * Where to send the user after a Google sign-in. The OAuth round trip leaves the app, so
 * the target is kept in sessionStorage for the callback page. It is read without being
 * cleared, which keeps it stable under StrictMode's double render.
 */

const KEY = "ocade.returnPath";

export function rememberReturnPath(path: string, storage: Storage | undefined = globalThis.sessionStorage): void {
  storage?.setItem(KEY, safeReturnPath(path));
}

export function readReturnPath(storage: Storage | undefined = globalThis.sessionStorage): string {
  return safeReturnPath(storage?.getItem(KEY) ?? undefined);
}
