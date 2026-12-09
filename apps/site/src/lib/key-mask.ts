/**
 * Keys are never shown in full. The UI displays the last four characters the
 * server returns, and a masked preview is built only from keys long enough that
 * four visible characters leave the rest hidden.
 */

const DOTS = "••••••••";
const MIN_LENGTH_FOR_SUFFIX = 12;

/** Masked preview of a raw key. Short keys reveal nothing. */
export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length < MIN_LENGTH_FOR_SUFFIX) return DOTS;
  return `${DOTS}${trimmed.slice(-4)}`;
}

/** Display text for the last-four value the server returned. */
export function formatLastFour(lastFour: string): string {
  const suffix = lastFour.replace(/[^A-Za-z0-9]/g, "").slice(-4);
  return suffix ? `${DOTS}${suffix}` : DOTS;
}
