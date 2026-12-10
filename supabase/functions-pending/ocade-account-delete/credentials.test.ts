/**
 * Token proof-time and secret comparison tests for ocade-account-delete. The tokens are unsigned
 * fixtures: lastProofFromToken reads the payload only, and the signature is checked by getUser.
 * Run with:
 *   node --test supabase/functions-pending/ocade-account-delete/credentials.test.ts
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { lastProofFromToken, sameSecret } from "./credentials.ts";

function token(payload: unknown): string {
  const encode = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.fixture-signature-not-checked`;
}

describe("the sign-in time from the amr claim", () => {
  test("the latest stamp wins, so an OTP after a password sets the proof time", () => {
    const at = lastProofFromToken(token({ amr: [{ method: "password", timestamp: 1000 }, { method: "totp", timestamp: 2000 }] }));

    assert.equal(at?.getTime(), 2000 * 1000);
  });

  test("a refreshed token keeps the original sign-in stamps, even though its iat is newer", () => {
    const at = lastProofFromToken(token({ iat: 9000, amr: [{ method: "password", timestamp: 1000 }] }));

    assert.equal(at?.getTime(), 1000 * 1000);
  });

  test("a token with no amr, or no numeric stamp, has no proof time", () => {
    assert.equal(lastProofFromToken(token({ sub: "user" })), null);
    assert.equal(lastProofFromToken(token({ amr: [] })), null);
    assert.equal(lastProofFromToken(token({ amr: [{ method: "password", timestamp: "1000" }] })), null);
    assert.equal(lastProofFromToken(token({ amr: "password" })), null);
  });

  test("a malformed token has no proof time and does not throw", () => {
    assert.equal(lastProofFromToken("not-a-token"), null);
    assert.equal(lastProofFromToken("a.%%%.c"), null);
    assert.equal(lastProofFromToken("a.bm90IGpzb24.c"), null);
  });
});

describe("secret comparison", () => {
  test("an identical secret matches and a different one does not", () => {
    assert.equal(sameSecret("service-key-123", "service-key-123"), true);
    assert.equal(sameSecret("service-key-124", "service-key-123"), false);
  });

  test("a different length never matches, including a prefix of the real key", () => {
    assert.equal(sameSecret("service-key", "service-key-123"), false);
    assert.equal(sameSecret("service-key-1234", "service-key-123"), false);
  });

  test("an empty presented key or an unset configured key never matches", () => {
    assert.equal(sameSecret("", "service-key-123"), false);
    assert.equal(sameSecret("", ""), false);
    assert.equal(sameSecret("anything", ""), false);
  });
});
