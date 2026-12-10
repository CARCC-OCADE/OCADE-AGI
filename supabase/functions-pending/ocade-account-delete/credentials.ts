/**
 * Reads the proof time from an access token and compares the platform service key. Pure apart from
 * timingSafeEqual, so the Node tests run the same code the Deno function does.
 *
 * The token is read WITHOUT verifying its signature. Call lastProofFromToken only on a token that
 * auth.getUser has already accepted in the same request.
 */
import { timingSafeEqual } from "node:crypto";

import { isRecord } from "../_shared/http.ts";

function base64UrlToText(part: string): string {
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/");

  return atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
}

function payloadOf(token: string): unknown {
  const part = token.split(".")[1];

  if (!part) {return null;}

  try {
    return JSON.parse(base64UrlToText(part));
  } catch {
    return null;
  }
}

/**
 * The most recent proof in the token's `amr` claim, as a Date. Supabase stamps each sign-in method
 * (password, otp, totp) in seconds, and a token refresh keeps the original stamps. That makes this
 * the sign-in time, not the time of the last refresh. The SQL gate reads the same claim.
 */
export function lastProofFromToken(token: string): Date | null {
  const payload = payloadOf(token);
  const amr = isRecord(payload) ? payload.amr : undefined;

  if (!Array.isArray(amr)) {return null;}

  let latest: number | null = null;

  for (const entry of amr) {
    const stamp = isRecord(entry) ? entry.timestamp : undefined;

    if (typeof stamp === "number" && Number.isFinite(stamp) && (latest === null || stamp > latest)) {
      latest = stamp;
    }
  }

  return latest === null ? null : new Date(latest * 1000);
}

/**
 * Constant-time equality for a presented secret and the configured one. An empty configured key
 * (the env var is unset) or an empty presented key never matches, so a blank header cannot pass.
 */
export function sameSecret(presented: string, configured: string): boolean {
  if (presented.length === 0 || configured.length === 0) {return false;}

  const a = new TextEncoder().encode(presented);
  const b = new TextEncoder().encode(configured);

  return a.length === b.length && timingSafeEqual(a, b);
}
