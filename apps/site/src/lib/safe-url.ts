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

const RETURN_ORIGIN = "https://return-path.invalid";

/**
 * Accepts a same-origin path only, so a crafted `from` cannot send users off-site. The value is
 * parsed the way a browser parses it: tabs and newlines are dropped, so "/\t/host" is the
 * protocol-relative "//host". A string-prefix check misses that, so the parsed origin decides.
 */
export function safeReturnPath(from: unknown, fallback = "/account"): string {
  if (typeof from !== "string" || !from.startsWith("/")) return fallback;
  const target = new URL(from, RETURN_ORIGIN);
  if (target.origin !== RETURN_ORIGIN) return fallback;
  return `${target.pathname}${target.search}${target.hash}`;
}
