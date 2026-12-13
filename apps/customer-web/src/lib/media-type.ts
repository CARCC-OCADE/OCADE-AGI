/**
 * What a file is, decided by its own first bytes. Reconstructed from
 * `_ssr/media-type-DN4WCvFY.mjs`. A declared media type is a guess that
 * anybody can make by renaming a file.
 */

/** The media type these bytes actually are, or null if they are not an accepted image. */
export function imageMediaType(head: Uint8Array): "image/png" | "image/jpeg" | "image/gif" | "image/webp" | null {
  const starts = (...bytes: number[]) => bytes.every((byte, at) => head[at] === byte);
  if (starts(137, 80, 78, 71)) return "image/png";
  if (starts(255, 216, 255)) return "image/jpeg";
  if (starts(71, 73, 70, 56)) return "image/gif";
  if (starts(82, 73, 70, 70) && head[8] === 87 && head[9] === 69 && head[10] === 66 && head[11] === 80) return "image/webp";
  return null;
}

/** Shape check only: the value is recorded for a person to read and never acted on. */
export function isMediaType(value: string): boolean {
  return /^[a-z0-9][a-z0-9!#$&^_.+-]{0,100}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,100}$/i.test(value);
}
