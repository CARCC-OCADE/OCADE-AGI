/**
 * Hashing and randomness for device pairing, device tokens and the account-deletion receipt.
 *
 * Only Web Crypto and `node:crypto` are used, so the same file runs under Deno (the edge runtime)
 * and under the Node test runner. Nothing here reads the environment.
 */
import { timingSafeEqual } from "node:crypto";

const CODE_SPACE = 1000000;
// Largest multiple of CODE_SPACE below 2^32. Values at or above it would bias the modulo.
const UNBIASED_LIMIT = Math.floor(4294967296 / CODE_SPACE) * CODE_SPACE;

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Lower-case hex SHA-256 of a UTF-8 string. Codes and tokens are stored only in this form. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));

  return bytesToHex(new Uint8Array(digest));
}

export function randomHex(byteLength: number): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** A 32-byte device token, base64url without padding. The caller hashes it before storage. */
export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";

  for (const byte of bytes) {binary += String.fromCharCode(byte);}

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A uniformly random six-digit code (leading zeros kept). */
export function randomCode(): string {
  for (;;) {
    const [value] = crypto.getRandomValues(new Uint32Array(1));

    if (value < UNBIASED_LIMIT) {return String(value % CODE_SPACE).padStart(6, "0");}
  }
}

/** Constant-time equality for two hex digests. Unequal lengths are unequal (lengths are public). */
export function hexEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);

  return a.length === b.length && timingSafeEqual(a, b);
}
