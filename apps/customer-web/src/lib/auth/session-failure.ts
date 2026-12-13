/**
 * Decides whether a failed session check may fall back to the cached session.
 * Reconstructed from `_ssr/session-failure-DFN43Jcp.mjs`.
 *
 * There is no such thing as a transport STATUS: any explicit HTTP status means
 * the server answered, so it fails closed. Only a request that never completed
 * may use the locally cached session.
 */

/** Substrings that only ever appear on a request that never got an answer. */
const TRANSPORT_MESSAGES = [
  "failed to fetch",
  "networkerror",
  "network error",
  "network request failed",
  "load failed",
  "fetch failed",
  "the internet connection appears to be offline",
  "err_internet_disconnected",
  "err_name_not_resolved",
  "err_connection",
  "getaddrinfo",
  "enotfound",
  "eai_again",
  "econnrefused",
  "econnreset",
  "etimedout",
  "timeout",
  "timed out",
  "aborted",
];

interface AuthErrorLike {
  name?: unknown;
  message?: unknown;
  status?: unknown;
  cause?: unknown;
}

function statusIsRejection(status: number): boolean {
  return status > 0;
}

function isRetryableTransport(err: AuthErrorLike): boolean {
  if (typeof err.status === "number" && statusIsRejection(err.status)) return false;
  return String(err.name ?? "").toLowerCase().includes("retryable");
}

export type AuthFailure = "rejected" | "transport";

export function classifyAuthFailure(error: unknown): AuthFailure {
  if (!error || typeof error !== "object") return "rejected";
  const err = error as AuthErrorLike;
  if (typeof err.status === "number" && statusIsRejection(err.status)) return "rejected";
  if (isRetryableTransport(err)) return "transport";
  const name = String(err.name ?? "").toLowerCase();
  if (name.includes("authapierror") || name.includes("sessionmissing")) return "rejected";
  if (name.includes("weakpassword") || name.includes("invalidcredentials")) return "rejected";
  const message = String(err.message ?? "").toLowerCase();
  if (TRANSPORT_MESSAGES.some((needle) => message.includes(needle))) return "transport";
  if (err.cause && err.cause !== error) return classifyAuthFailure(err.cause);
  return "rejected";
}

/** True only when it is safe to stand in the locally persisted session. */
export function mayUseCachedSession(error: unknown): boolean {
  return classifyAuthFailure(error) === "transport";
}

/** Is a cached session still usable on its own terms? Expiry is a timestamp, so no network is needed. */
export function cachedSessionIsCurrent(
  session: { expires_at?: number } | null | undefined,
  now: number = Date.now(),
): boolean {
  return (session?.expires_at ? session.expires_at * 1000 : 0) > now;
}
