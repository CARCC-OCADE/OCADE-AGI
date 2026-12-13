/**
 * Where to go after sign-in. Reconstructed from the `safeNext` / `rememberNext`
 * block in `_ssr/router-CbuqDVNT.mjs`. Untrusted input: only same-origin paths pass.
 */

/** Resolve a `next` parameter to a path OCADE may navigate to, or null. */
export function safeNext(value: string | null | undefined, origin?: string): string | null {
  if (!value) return null;
  const base = origin ?? (typeof window === "undefined" ? undefined : window.location.origin);
  if (!base) return /^\/[^/\\]/.test(value) || value === "/" ? value : null;
  let resolved: URL;
  try {
    resolved = new URL(value, base);
  } catch {
    return null;
  }
  if (resolved.origin !== new URL(base).origin) return null;
  const path = `${resolved.pathname}${resolved.search}${resolved.hash}`;
  return path.startsWith("//") ? null : path;
}

const NEXT_KEY = "ocade:auth:next";

/** Where to go after the provider sends the person back. Kept in this tab only. */
export function rememberNext(path: string): void {
  try {
    if (path === "/") window.sessionStorage.removeItem(NEXT_KEY);
    else window.sessionStorage.setItem(NEXT_KEY, path);
  } catch {
    /* storage is unavailable: the person lands on Chat, which is safe */
  }
}

/** The remembered destination, still checked by `safeNext`. Read, not taken. */
export function rememberedNext(): string | null {
  try {
    return window.sessionStorage.getItem(NEXT_KEY);
  } catch {
    return null;
  }
}
