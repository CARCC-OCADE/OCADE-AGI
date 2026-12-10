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

const SAME_ORIGIN_PROBE = "https://return-path.invalid";

/** Accepts a same-origin absolute path only, so a crafted `from` cannot send users off-site. */
export function safeReturnPath(from: unknown, fallback = "/account-settings"): string {
  if (typeof from !== "string") return fallback;
  if (!from.startsWith("/") || from.startsWith("//") || from.startsWith("/\\")) return fallback;
  // Browsers drop tab, LF and CR before parsing, so "/\t/host" becomes "//host" (another origin).
  if (/[\t\n\r]/.test(from)) return fallback;
  if (new URL(from, SAME_ORIGIN_PROBE).origin !== SAME_ORIGIN_PROBE) return fallback;
  return from;
}
