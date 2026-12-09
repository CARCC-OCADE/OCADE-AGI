/**
 * The browser routes (device pairing, account deletion, provider keys) accept requests
 * only from the site origin: the server answers 403 to any other Origin. The page checks
 * the same rule first, so a preview or a new host shows a clear notice instead of a
 * request that will always fail.
 */

export const DEFAULT_SITE_ORIGIN = "https://ocade.in";

export interface PublicOriginEnv {
  VITE_SITE_ORIGIN?: string;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost"]);

/**
 * Reads the origin the browser routes expect. An https origin without a path is accepted,
 * and so is loopback http for local builds and the end-to-end tests.
 */
export function readSiteOrigin(env: PublicOriginEnv): string {
  const configured = env.VITE_SITE_ORIGIN?.trim() ?? "";
  if (!configured) return DEFAULT_SITE_ORIGIN;
  try {
    const parsed = new URL(configured);
    const isPlainOrigin = parsed.pathname === "/" && !parsed.search && !parsed.hash;
    const allowedScheme = parsed.protocol === "https:" || (parsed.protocol === "http:" && LOOPBACK.has(parsed.hostname));
    return allowedScheme && isPlainOrigin ? parsed.origin : DEFAULT_SITE_ORIGIN;
  } catch {
    return DEFAULT_SITE_ORIGIN;
  }
}

export const SITE_ORIGIN = readSiteOrigin(import.meta.env);

export function isOnSiteOrigin(currentOrigin: string, siteOrigin: string = SITE_ORIGIN): boolean {
  return currentOrigin === siteOrigin;
}
