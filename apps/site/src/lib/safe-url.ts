/** Guards for values that come from outside the page: produced-file links and post-sign-in redirects. */

/** Only https links are rendered as anchors; anything else (javascript:, data:, http:) is shown as plain text. */
export function safeFileUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/**
 * Produced-file links point into the project's storage. Only an https link on that origin is
 * rendered as an anchor; any other host is shown as plain text. `storageOrigin` is null when the
 * build has no Supabase config, so no file link is rendered at all.
 */
export function safeStorageFileUrl(url: string, storageOrigin: string | null): string | null {
  if (storageOrigin === null) return null;
  const href = safeFileUrl(url);
  return href !== null && new URL(href).origin === storageOrigin ? href : null;
}

/** Accepts a same-origin absolute path only, so a crafted `from` cannot send users off-site. */
export function safeReturnPath(from: unknown, fallback = "/account"): string {
  if (typeof from !== "string") return fallback;
  if (!from.startsWith("/") || from.startsWith("//") || from.startsWith("/\\")) return fallback;
  return from;
}
