/**
 * Behaviour tests for the response and request helpers. Run with:
 *   node --test supabase/functions-pending/_shared/http.test.ts
 * (Deno runs the same file: deno test supabase/functions-pending/_shared/http.test.ts)
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  MAX_JSON_BYTES,
  SITE_ORIGIN,
  bearerToken,
  bodyFailure,
  clientAddress,
  fail,
  isRecord,
  json,
  originAllowed,
  preflight,
  readJson,
} from "./http.ts";

const DEFAULT_METHODS = "POST, OPTIONS";

function jsonRequest(text: string, headers: Record<string, string> = {}): Request {
  return new Request("https://edge.test/fn", { method: "POST", body: text, headers });
}

describe("json", () => {
  test("returns the given status with the body serialised as JSON", async () => {
    const response = json(201, { id: "abc", count: 2 });

    assert.equal(response.status, 201);
    assert.equal(response.headers.get("Content-Type"), "application/json");
    assert.deepEqual(await response.json(), { id: "abc", count: 2 });
  });

  test("sends the no-store and nosniff headers and the site CORS origin", () => {
    const response = json(200, {});

    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), SITE_ORIGIN);
    assert.equal(response.headers.get("Vary"), "Origin");
  });

  test("defaults the allowed methods to POST and OPTIONS", () => {
    assert.equal(json(200, {}).headers.get("Access-Control-Allow-Methods"), DEFAULT_METHODS);
  });

  test("uses the allowed methods it is given", () => {
    assert.equal(json(200, {}, "GET, OPTIONS").headers.get("Access-Control-Allow-Methods"), "GET, OPTIONS");
  });
});

describe("fail", () => {
  test("returns the status with the body exactly { error: code }", async () => {
    const response = fail(409, "already_paired");

    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "already_paired" });
  });

  test("passes the allowed methods through to the headers", () => {
    assert.equal(fail(405, "method_not_allowed", "POST").headers.get("Access-Control-Allow-Methods"), "POST");
  });
});

describe("preflight", () => {
  test("returns 204 with no body and the given allowed methods", async () => {
    const response = preflight("POST, OPTIONS");

    assert.equal(response.status, 204);
    assert.equal(response.body, null);
    assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), SITE_ORIGIN);
  });
});

describe("originAllowed", () => {
  test("allows a request with no Origin on a companion route and refuses it on a browser route", () => {
    const request = new Request("https://edge.test/fn");

    assert.equal(originAllowed(request, false), true);
    assert.equal(originAllowed(request, true), false);
  });

  test("allows the site origin on both route kinds", () => {
    const request = new Request("https://edge.test/fn", { headers: { Origin: SITE_ORIGIN } });

    assert.equal(originAllowed(request, false), true);
    assert.equal(originAllowed(request, true), true);
  });

  test("refuses a foreign origin on both route kinds", () => {
    const request = new Request("https://edge.test/fn", { headers: { Origin: "https://evil.example" } });

    assert.equal(originAllowed(request, false), false);
    assert.equal(originAllowed(request, true), false);
  });
});

describe("bodyFailure", () => {
  test("maps 413 to request_too_large", async () => {
    const response = bodyFailure(413);

    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "request_too_large" });
  });

  test("maps 400 to invalid_request", async () => {
    const response = bodyFailure(400);

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "invalid_request" });
  });
});

describe("bearerToken", () => {
  test("returns the token after a Bearer scheme", () => {
    assert.equal(bearerToken(new Request("https://edge.test", { headers: { Authorization: "Bearer abc.def" } })), "abc.def");
  });

  test("accepts the scheme in any letter case", () => {
    assert.equal(bearerToken(new Request("https://edge.test", { headers: { Authorization: "bEaReR xyz" } })), "xyz");
  });

  test("returns null when there is no Authorization header", () => {
    assert.equal(bearerToken(new Request("https://edge.test")), null);
  });

  test("returns null for another scheme, a bare scheme, or extra words", () => {
    for (const Authorization of ["Basic abc", "Bearer", "Bearer a b", "Bearer "]) {
      assert.equal(bearerToken(new Request("https://edge.test", { headers: { Authorization } })), null, Authorization);
    }
  });
});

describe("readJson", () => {
  test("parses a JSON body", async () => {
    assert.deepEqual(await readJson(jsonRequest('{"code":"123456"}')), { ok: true, value: { code: "123456" } });
  });

  test("returns an undefined value for an empty or whitespace-only body", async () => {
    assert.deepEqual(await readJson(jsonRequest("")), { ok: true, value: undefined });
    assert.deepEqual(await readJson(jsonRequest("  \n\t ")), { ok: true, value: undefined });
  });

  test("refuses malformed JSON with status 400", async () => {
    assert.deepEqual(await readJson(jsonRequest("{not json")), { ok: false, status: 400 });
  });

  test("refuses a body larger than the limit with status 413", async () => {
    const body = JSON.stringify({ padding: "x".repeat(MAX_JSON_BYTES) });

    assert.deepEqual(await readJson(jsonRequest(body)), { ok: false, status: 413 });
  });

  test("accepts a body exactly at the limit", async () => {
    const body = `"${"x".repeat(MAX_JSON_BYTES - 2)}"`;

    assert.equal(new TextEncoder().encode(body).length, MAX_JSON_BYTES);
    assert.equal((await readJson(jsonRequest(body))).ok, true);
  });

  test("measures the limit in UTF-8 bytes, not characters", async () => {
    // "é" is two bytes, so three of them (six bytes) exceed a four-byte limit though they are three characters.
    assert.deepEqual(await readJson(jsonRequest('"ééé"'), 4), { ok: false, status: 413 });
    assert.equal((await readJson(jsonRequest('"éé"'), 6)).ok, true);
  });
});

describe("clientAddress", () => {
  test("returns the last X-Forwarded-For entry, the one the gateway appended", () => {
    const request = new Request("https://edge.test", { headers: { "x-forwarded-for": "10.0.0.9, 203.0.113.7" } });

    assert.equal(clientAddress(request), "203.0.113.7");
  });

  test("trims whitespace around the entry", () => {
    const request = new Request("https://edge.test", { headers: { "x-forwarded-for": "198.51.100.2 ,  192.0.2.4  " } });

    assert.equal(clientAddress(request), "192.0.2.4");
  });

  test("returns unknown when the header is absent or empty", () => {
    assert.equal(clientAddress(new Request("https://edge.test")), "unknown");
    assert.equal(clientAddress(new Request("https://edge.test", { headers: { "x-forwarded-for": "" } })), "unknown");
  });
});

describe("isRecord", () => {
  test("is true for plain objects", () => {
    assert.equal(isRecord({}), true);
    assert.equal(isRecord({ a: 1 }), true);
  });

  test("is false for arrays, null, primitives and undefined", () => {
    for (const value of [[], [1], null, undefined, "text", 0, true]) {
      assert.equal(isRecord(value), false, String(value));
    }
  });
});
