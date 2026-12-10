/**
 * Behaviour tests for the hashing and randomness helpers. Run with:
 *   node --test supabase/functions-pending/_shared/crypto.test.ts
 * (Deno runs the same file: deno test supabase/functions-pending/_shared/crypto.test.ts)
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { bytesToHex, hexEqual, randomCode, randomHex, randomToken, sha256Hex } from "./crypto.ts";

const HEX = /^[0-9a-f]*$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

describe("sha256Hex", () => {
  test("returns the standard SHA-256 digest as 64 lower-case hex characters", async () => {
    assert.equal(
      await sha256Hex("abc"),
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  test("is deterministic for the same input", async () => {
    assert.equal(await sha256Hex("device-code-123456"), await sha256Hex("device-code-123456"));
  });

  test("differs for different inputs, including inputs that differ only in case or whitespace", async () => {
    const digests = await Promise.all(["token", "Token", "token ", "tokeN"].map((text) => sha256Hex(text)));

    assert.equal(new Set(digests).size, digests.length);
  });

  test("hashes the UTF-8 bytes, so multi-byte text is covered by the same digest as its encoding", async () => {
    const encoded = new TextEncoder().encode("café");
    const viaBytes = await crypto.subtle.digest("SHA-256", encoded);

    assert.equal(await sha256Hex("café"), bytesToHex(new Uint8Array(viaBytes)));
  });
});

describe("bytesToHex", () => {
  test("encodes each byte as two lower-case hex digits, keeping leading zeros", () => {
    assert.equal(bytesToHex(new Uint8Array([0, 15, 16, 255])), "000f10ff");
  });

  test("returns an empty string for no bytes", () => {
    assert.equal(bytesToHex(new Uint8Array([])), "");
  });
});

describe("randomHex", () => {
  test("returns twice the byte length in hex characters", () => {
    for (const byteLength of [1, 8, 16, 32]) {
      const value = randomHex(byteLength);

      assert.equal(value.length, byteLength * 2);
      assert.match(value, HEX);
    }
  });

  test("returns an empty string for zero bytes", () => {
    assert.equal(randomHex(0), "");
  });

  test("returns different values on successive calls", () => {
    assert.notEqual(randomHex(16), randomHex(16));
  });
});

describe("randomToken", () => {
  test("returns a 32-byte base64url token with no padding, so 43 characters from the url-safe alphabet", () => {
    for (let i = 0; i < 50; i++) {
      const token = randomToken();

      assert.equal(token.length, 43);
      assert.match(token, BASE64URL);
      assert.ok(!token.includes("="), "no padding");
      assert.ok(!token.includes("+") && !token.includes("/"), "no standard-base64 characters");
    }
  });

  test("returns different tokens on successive calls", () => {
    const tokens = new Set(Array.from({ length: 20 }, () => randomToken()));

    assert.equal(tokens.size, 20);
  });
});

describe("randomCode", () => {
  test("returns six decimal digits", () => {
    for (let i = 0; i < 200; i++) {
      assert.match(randomCode(), /^\d{6}$/);
    }
  });

  test("keeps leading zeros", (t) => {
    // A raw value of 42 maps to the code "000042"; the mock makes the outcome deterministic.
    t.mock.method(crypto, "getRandomValues", (array: Uint32Array) => {
      array[0] = 42;

      return array;
    });

    assert.equal(randomCode(), "000042");
  });

  test("redraws a value from the biased tail of the 32-bit range instead of using it", (t) => {
    // 4294967295 is above the largest multiple of 10^6 below 2^32, so using it would bias the code.
    const draws = [4294967295, 123456];
    t.mock.method(crypto, "getRandomValues", (array: Uint32Array) => {
      array[0] = draws.shift() as number;

      return array;
    });

    assert.equal(randomCode(), "123456");
    assert.equal(draws.length, 0);
  });
});

describe("hexEqual", () => {
  test("is true for identical digests", async () => {
    const digest = await sha256Hex("secret");

    assert.equal(hexEqual(digest, digest), true);
    assert.equal(hexEqual(digest, await sha256Hex("secret")), true);
  });

  test("is false for same-length digests that differ in one character", async () => {
    const digest = await sha256Hex("secret");
    const flipped = (digest[0] === "a" ? "b" : "a") + digest.slice(1);

    assert.equal(hexEqual(digest, flipped), false);
  });

  test("is false, without throwing, when the lengths differ", async () => {
    const digest = await sha256Hex("secret");

    assert.equal(hexEqual(digest, digest.slice(0, 63)), false);
    assert.equal(hexEqual(digest.slice(0, 63), digest), false);
    assert.equal(hexEqual(digest, `${digest}0`), false);
    assert.equal(hexEqual("", "0"), false);
  });

  test("is true for two empty strings", () => {
    assert.equal(hexEqual("", ""), true);
  });
});
