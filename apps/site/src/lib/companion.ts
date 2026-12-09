/**
 * Where the OCADE companion installer is downloaded from. The value is public build
 * config (VITE_COMPANION_DOWNLOAD_URL), so a release host can change without a code
 * edit. Only https URLs and same-origin paths are accepted; anything else falls back
 * to the default path, so a bad value can never send the link off-site over http.
 */

export const DEFAULT_COMPANION_DOWNLOAD_URL = "/downloads/ocade-companion";

export interface PublicCompanionEnv {
  VITE_COMPANION_DOWNLOAD_URL?: string;
}

export function readCompanionDownloadUrl(env: PublicCompanionEnv): string {
  const configured = env.VITE_COMPANION_DOWNLOAD_URL?.trim() ?? "";
  if (!configured) return DEFAULT_COMPANION_DOWNLOAD_URL;
  if (configured.startsWith("/") && !configured.startsWith("//") && !configured.startsWith("/\\")) {
    return configured;
  }
  try {
    const parsed = new URL(configured);
    return parsed.protocol === "https:" ? parsed.href : DEFAULT_COMPANION_DOWNLOAD_URL;
  } catch {
    return DEFAULT_COMPANION_DOWNLOAD_URL;
  }
}

export const COMPANION_DOWNLOAD_URL = readCompanionDownloadUrl(import.meta.env);
