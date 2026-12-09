import { safeFileUrl } from "./safe-url";

/**
 * Where the OCADE companion installer is published.
 *
 * VITE_COMPANION_DOWNLOAD_URL (an https URL, set at build time) names the release
 * location. Without it, the link falls back to DEFAULT_COMPANION_DOWNLOAD_PATH, a
 * path under the ocade-releases bucket that this repository does not publish yet.
 * The companion release artifact key does not exist in scripts/ or the release
 * tests, so the default is reported as unpublished rather than presented as live.
 */
export const DEFAULT_COMPANION_DOWNLOAD_PATH = "/ocade-releases/companion/latest";

export interface CompanionDownload {
  url: string;
  /** False when the link is the unpublished default path. */
  published: boolean;
}

/** Reads a configured URL with the same https-only rule as produced-file links. Anything else uses the default. */
export function resolveCompanionDownload(configured: string | undefined): CompanionDownload {
  const trimmed = configured?.trim() ?? "";
  const url = trimmed === "" ? null : safeFileUrl(trimmed);
  if (url) return { url, published: true };
  return { url: DEFAULT_COMPANION_DOWNLOAD_PATH, published: false };
}

export const companionDownload: CompanionDownload = resolveCompanionDownload(
  import.meta.env.VITE_COMPANION_DOWNLOAD_URL,
);
