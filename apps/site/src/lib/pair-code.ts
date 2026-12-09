/** Pairing codes are six digits. Users often paste them with spaces or dashes. */

const PAIR_CODE = /^\d{6}$/;

/** Strips spaces and dashes; returns null unless exactly six digits remain. */
export function normalizePairCode(input: string): string | null {
  const compact = input.replace(/[\s-]/g, "");
  return PAIR_CODE.test(compact) ? compact : null;
}
