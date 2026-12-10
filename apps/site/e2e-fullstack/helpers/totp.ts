import { createHmac } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, "");
  let bits = "";
  for (const ch of clean) {
    const index = ALPHABET.indexOf(ch);
    if (index < 0) throw new Error("not a base32 secret");
    bits += index.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** RFC 6238 TOTP (HMAC-SHA1, 30 s step) with the given number of digits. */
export function totp(secret: string, atMs: number = Date.now(), digits = 6): string {
  const counter = Math.floor(atMs / 1000 / 30);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", base32Decode(secret)).update(message).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const value = hmac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 10 ** digits).padStart(digits, "0");
}

/**
 * A code that is valid now, differs from `avoid`, and has at least 3 s left in its step, so the
 * server does not see it a step late. Waits (up to ~35 s) when needed.
 */
export async function freshCode(secret: string, avoid?: string): Promise<string> {
  for (let i = 0; i < 80; i += 1) {
    const now = Date.now();
    const remaining = 30_000 - (now % 30_000);
    const code = totp(secret, now);
    if (remaining >= 3000 && code !== avoid) return code;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("could not get a fresh TOTP code");
}
