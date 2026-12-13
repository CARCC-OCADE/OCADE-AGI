/**
 * Cross-origin isolation, decided per route. Reconstructed from
 * `src/lib/security/isolation.ts` (bundle `__index.mjs`, `_ssr/ssr.mjs`).
 *
 * `SharedArrayBuffer` (and therefore threaded WebAssembly) needs
 *   Cross-Origin-Opener-Policy: same-origin
 *   Cross-Origin-Embedder-Policy: credentialless
 * The sign-in path is excluded because COOP `same-origin` severs `window.opener`
 * and the sign-in popup branch depends on it.
 */

/** Paths that must never be isolated. Segment-aware: `/auth-help` is not under `/auth`. */
const NEVER_ISOLATED_PATH_PREFIXES = ["/auth"];

export const COEP_VALUE = "credentialless";
export const COOP_ISOLATED = "same-origin";
export const COOP_DEFAULT = "same-origin-allow-popups";

/** Resolve dot segments and drop the query and hash. A traversal such as `/auth/../x` is resolved first. */
export function normalisePath(pathname: string): string {
  if (typeof pathname !== "string" || pathname.length === 0) return "/";
  const withoutQuery = pathname.split(/[?#]/)[0];
  const resolved: string[] = [];
  for (const segment of withoutQuery.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      resolved.pop();
      continue;
    }
    resolved.push(segment);
  }
  return resolved.length > 0 ? `/${resolved.join("/")}` : "/";
}

function underPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export function shouldIsolate(pathname: string): boolean {
  const path = normalisePath(pathname);
  return !NEVER_ISOLATED_PATH_PREFIXES.some((prefix) => underPrefix(path, prefix));
}

/** The two headers this path should carry. */
export function isolationHeadersFor(pathname: string): Record<string, string> {
  if (!shouldIsolate(pathname)) return { "cross-origin-opener-policy": COOP_DEFAULT };
  return {
    "cross-origin-opener-policy": COOP_ISOLATED,
    "cross-origin-embedder-policy": COEP_VALUE,
  };
}

/** True when moving between the two paths needs a full document load. */
export function needsFullNavigation(from: string, to: string): boolean {
  return shouldIsolate(from) !== shouldIsolate(to);
}

/** Where a document should navigate to become isolated, if anywhere. Returns null when nothing is needed.
 * The caller must try this at most once: a browser that ignores `credentialless` never reports isolated. */
export function isolationUpgradeTarget(input: {
  pathname: string;
  isolated: boolean;
  alreadyTried: boolean;
}): string | null {
  if (input.alreadyTried) return null;
  if (!shouldIsolate(input.pathname)) return null;
  if (input.isolated) return null;
  return input.pathname;
}
