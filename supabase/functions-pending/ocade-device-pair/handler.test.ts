/**
 * Behaviour tests for ocade-device-pair. They drive handleDevicePair with an in-memory store that
 * enforces the same guarded updates as the SQL, and with an injected clock. Run with:
 *   node --test supabase/functions-pending/ocade-device-pair/handler.test.ts
 * (Deno runs the same file: deno test supabase/functions-pending/ocade-device-pair/handler.test.ts)
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { sha256Hex } from "../_shared/crypto.ts";
import { codeHash, CODE_TTL_MS, FAILURE_WINDOW_MS, MAX_FAILURES, type FailureWindow, type LivePairing } from "./pairing.ts";
import { handleDevicePair, type PairDeps, type PairStore } from "./handler.ts";

const BASE = "https://project.example.test/functions/v1/ocade-device-pair";
const SITE = "https://ocade.in";
const USER = "00000000-0000-4000-8000-000000000001";
const OTHER_USER = "00000000-0000-4000-8000-000000000002";
const FAKE_TOKEN_SEED = "fake-token-seed-for-tests-only";

interface Row {
  id: string;
  userId: string;
  salt: string;
  hash: string;
  expiresAt: Date;
  consumedAt: Date | null;
}

class MemoryStore implements PairStore {
  rows: Row[] = [];
  devices: { id: string; userId: string; name: string; platform: string }[] = [];
  tokens: { deviceId: string; userId: string; tokenHash: string }[] = [];
  throttle = new Map<string, { failures: number; startedAt: Date }>();
  failTokenInsert = false;
  #seq = 0;
  readonly clock: { now: Date };

  constructor(clock: { now: Date }) {
    this.clock = clock;
  }

  async livePairings(now: Date): Promise<LivePairing[]> {
    return this.rows
      .filter((row) => row.consumedAt === null && row.expiresAt > now)
      .map((row) => ({ id: row.id, userId: row.userId, salt: row.salt, hash: row.hash }));
  }

  async insertPairing(row: { userId: string; salt: string; hash: string; expiresAt: Date }): Promise<void> {
    this.rows.push({ id: `pairing-${++this.#seq}`, userId: row.userId, salt: row.salt, hash: row.hash, expiresAt: row.expiresAt, consumedAt: null });
  }

  async consumePairing(id: string, now: Date): Promise<boolean> {
    const row = this.rows.find((candidate) => candidate.id === id);

    if (!row || row.consumedAt !== null || row.expiresAt <= now) {return false;}
    row.consumedAt = now;

    return true;
  }

  async createDevice(userId: string, name: string, platform: string): Promise<string> {
    const id = `device-${++this.#seq}`;
    this.devices.push({ id, userId, name, platform });

    return id;
  }

  async deleteDevice(deviceId: string): Promise<void> {
    this.devices = this.devices.filter((device) => device.id !== deviceId);
    this.tokens = this.tokens.filter((token) => token.deviceId !== deviceId);
  }

  async insertToken(deviceId: string, userId: string, tokenHash: string): Promise<void> {
    if (this.failTokenInsert) {throw new Error("simulated outage");}
    this.tokens.push({ deviceId, userId, tokenHash });
  }

  async failureWindow(clientHash: string): Promise<FailureWindow | null> {
    return this.throttle.get(clientHash) ?? null;
  }

  async recordFailure(clientHash: string): Promise<void> {
    const now = this.clock.now;
    const current = this.throttle.get(clientHash);

    // Mirrors ocade_device_pair_record_failure: a window older than the limit restarts.
    if (!current || now.getTime() - current.startedAt.getTime() > FAILURE_WINDOW_MS) {
      this.throttle.set(clientHash, { failures: 1, startedAt: now });
    } else {
      this.throttle.set(clientHash, { failures: current.failures + 1, startedAt: current.startedAt });
    }
  }
}

interface Harness {
  store: MemoryStore;
  clock: { now: Date };
  deps: PairDeps;
  /** The next codes the generator returns, in order. */
  codes: string[];
}

function harness(): Harness {
  const clock = { now: new Date("2026-12-09T12:00:00.000Z") };
  const store = new MemoryStore(clock);
  const codes: string[] = [];
  const validUsers = new Set([USER, OTHER_USER]);
  let tokenCounter = 0;
  const deps: PairDeps = {
    store,
    async verifyUser(token) {
      return validUsers.has(token) ? token : null;
    },
    now: () => new Date(clock.now),
    randomCode: () => codes.shift() ?? "999999",
    randomSalt: () => `${String(++tokenCounter).padStart(2, "0")}${"a".repeat(30)}`,
    randomToken: () => `${FAKE_TOKEN_SEED}-${++tokenCounter}-${"b".repeat(20)}`,
  };

  return { store, clock, deps, codes };
}

function start(token: string | null, origin: string | null = SITE): Request {
  const headers: Record<string, string> = {};

  if (token) {headers.Authorization = `Bearer ${token}`;}
  if (origin) {headers.Origin = origin;}

  return new Request(`${BASE}/start`, { method: "POST", headers });
}

function complete(body: unknown, options: { client?: string; origin?: string; raw?: string; path?: string } = {}): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json", "x-forwarded-for": options.client ?? "198.51.100.7" };

  if (options.origin) {headers.Origin = options.origin;}

  return new Request(`${BASE}${options.path ?? "/complete"}`, {
    method: "POST",
    headers,
    body: options.raw ?? JSON.stringify(body),
  });
}

const goodBody = (code: string) => ({ code, device_name: "  Studio laptop  ", platform: "linux" });

/** Issues a code whose value is chosen by the test (the next draw from the generator). */
async function issueCode(h: Harness, token = USER, code = "123456"): Promise<string> {
  h.codes.unshift(code);
  const response = await handleDevicePair(start(token), h.deps);

  assert.equal(response.status, 200);

  return ((await response.json()) as { code: string }).code;
}

describe("POST /start (site, user JWT)", () => {
  test("refuses a request without a valid user JWT", async () => {
    const h = harness();

    const missing = await handleDevicePair(start(null), h.deps);
    const invalid = await handleDevicePair(start("not-a-user"), h.deps);

    assert.equal(missing.status, 401);
    assert.deepEqual(await missing.json(), { error: "authentication_required" });
    assert.equal(invalid.status, 401);
    assert.equal(h.store.rows.length, 0);
  });

  test("returns a six-digit code that expires in ten minutes and stores only a salted hash", async () => {
    const h = harness();
    h.codes.push("045678");
    const response = await handleDevicePair(start(USER), h.deps);
    const body = (await response.json()) as { code: string; expires_at: string };

    assert.equal(response.status, 200);
    assert.equal(body.code, "045678");
    assert.equal(Date.parse(body.expires_at), h.clock.now.getTime() + CODE_TTL_MS);

    const [row] = h.store.rows;
    assert.equal(row.hash, await codeHash(row.salt, "045678"));
    assert.equal(JSON.stringify(h.store.rows).includes("045678"), false, "the code itself must not be stored");
  });

  test("never issues a code that an existing live pairing already matches", async () => {
    const h = harness();
    await issueCode(h, USER, "111111");

    h.codes.push("111111", "222222");
    const second = await handleDevicePair(start(OTHER_USER), h.deps);

    assert.equal(((await second.json()) as { code: string }).code, "222222");
  });

  test("answers CORS only for the site origin and refuses a missing origin", async () => {
    const h = harness();
    const refused = await handleDevicePair(start(USER, null), h.deps);
    const ok = await handleDevicePair(start(USER), h.deps);

    assert.equal(refused.status, 403);
    assert.deepEqual(await refused.json(), { error: "origin_not_allowed" });
    assert.equal(ok.headers.get("Access-Control-Allow-Origin"), SITE);
    assert.equal(ok.headers.get("Cache-Control"), "no-store");
  });
});

describe("POST /complete (companion)", () => {
  test("exchanges a live code for a device and a token, storing only the token's hash", async () => {
    const h = harness();
    const code = await issueCode(h, USER, "314159");

    const response = await handleDevicePair(complete(goodBody(code)), h.deps);
    const body = (await response.json()) as { device_id: string; token: string };

    assert.equal(response.status, 200);
    assert.equal(body.device_id, h.store.devices[0].id);
    assert.equal(h.store.devices[0].name, "Studio laptop", "name is trimmed");
    assert.equal(h.store.devices[0].userId, USER);
    assert.ok(body.token.length >= 32, "token is at least 32 random bytes in base64url");

    assert.equal(h.store.tokens.length, 1);
    assert.equal(h.store.tokens[0].tokenHash, await sha256Hex(body.token));
    assert.equal(JSON.stringify(h.store).includes(body.token), false, "plaintext token is never stored");
    assert.notEqual(h.store.tokens[0].tokenHash, body.token);
  });

  test("answers the same body on the bare function root", async () => {
    const h = harness();
    const code = await issueCode(h);

    const response = await handleDevicePair(complete(goodBody(code), { path: "" }), h.deps);

    assert.equal(response.status, 200);
  });

  test("refuses a wrong code without echoing it", async () => {
    const h = harness();
    await issueCode(h, USER, "271828");

    const response = await handleDevicePair(complete(goodBody("000001")), h.deps);
    const text = await response.text();

    assert.equal(response.status, 401);
    assert.deepEqual(JSON.parse(text), { error: "invalid_code" });
    assert.equal(text.includes("000001"), false);
    assert.equal(h.store.devices.length, 0);
  });

  test("refuses an expired code", async () => {
    const h = harness();
    const code = await issueCode(h);

    h.clock.now = new Date(h.clock.now.getTime() + CODE_TTL_MS);
    const response = await handleDevicePair(complete(goodBody(code)), h.deps);

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "invalid_code" });
    assert.equal(h.store.devices.length, 0);
  });

  test("a code works once: replay after success is refused and creates nothing new", async () => {
    const h = harness();
    const code = await issueCode(h);

    const first = await handleDevicePair(complete(goodBody(code)), h.deps);
    const replay = await handleDevicePair(complete(goodBody(code), { client: "198.51.100.8" }), h.deps);

    assert.equal(first.status, 200);
    assert.equal(replay.status, 401);
    assert.deepEqual(await replay.json(), { error: "invalid_code" });
    assert.equal(h.store.devices.length, 1);
    assert.equal(h.store.tokens.length, 1);
  });

  test("after five failures from one client, even the right code is refused until the window passes", async () => {
    const h = harness();
    const code = await issueCode(h, USER, "161803");

    for (let attempt = 0; attempt < MAX_FAILURES; attempt++) {
      const wrong = await handleDevicePair(complete(goodBody("000002")), h.deps);

      assert.equal(wrong.status, 401);
    }

    const locked = await handleDevicePair(complete(goodBody(code)), h.deps);

    assert.equal(locked.status, 429);
    assert.deepEqual(await locked.json(), { error: "too_many_attempts" });
    assert.equal(h.store.devices.length, 0);

    h.clock.now = new Date(h.clock.now.getTime() + FAILURE_WINDOW_MS + 1);
    const freshCode = await issueCode(h, USER, "141421");
    const unlocked = await handleDevicePair(complete(goodBody(freshCode)), h.deps);

    assert.equal(unlocked.status, 200);
  });

  test("the failure window belongs to one client, so another address can still pair", async () => {
    const h = harness();
    const code = await issueCode(h, USER, "577215");

    for (let attempt = 0; attempt < MAX_FAILURES; attempt++) {
      await handleDevicePair(complete(goodBody("000003"), { client: "203.0.113.9" }), h.deps);
    }

    const response = await handleDevicePair(complete(goodBody(code), { client: "203.0.113.10" }), h.deps);

    assert.equal(response.status, 200);
  });

  test("uses the last X-Forwarded-For entry, so a client cannot rotate its bucket by prefixing addresses", async () => {
    const h = harness();
    const code = await issueCode(h, USER, "693147");

    for (let attempt = 0; attempt < MAX_FAILURES; attempt++) {
      await handleDevicePair(complete(goodBody("000004"), { client: "192.0.2.1, 198.51.100.7" }), h.deps);
    }

    const response = await handleDevicePair(complete(goodBody(code), { client: "192.0.2.2, 198.51.100.7" }), h.deps);

    assert.equal(response.status, 429);
  });

  test("rejects malformed bodies before any lookup", async () => {
    const h = harness();
    const cases: [string, Request, number][] = [
      ["five digits", complete({ ...goodBody("12345") }), 400],
      ["letters", complete({ ...goodBody("1234A6") }), 400],
      ["empty name", complete({ ...goodBody("123456"), device_name: "   " }), 400],
      ["long name", complete({ ...goodBody("123456"), device_name: "x".repeat(65) }), 400],
      ["unknown platform", complete({ ...goodBody("123456"), platform: "freebsd" }), 400],
      ["not JSON", complete(null, { raw: "{nope" }), 400],
      ["oversized body", complete(null, { raw: JSON.stringify({ code: "123456", pad: "x".repeat(5000) }) }), 413],
    ];

    for (const [, request, status] of cases) {
      const response = await handleDevicePair(request, h.deps);

      assert.equal(response.status, status);
      assert.ok(["invalid_request", "request_too_large"].includes(((await response.json()) as { error: string }).error));
    }
    assert.equal(h.store.throttle.size, 0, "malformed bodies never count as failed attempts");
  });

  test("refuses a foreign browser origin, and accepts a companion request with no origin", async () => {
    const h = harness();
    const code = await issueCode(h);

    const foreign = await handleDevicePair(complete(goodBody(code), { origin: "https://evil.example" }), h.deps);
    const companion = await handleDevicePair(complete(goodBody(code)), h.deps);

    assert.equal(foreign.status, 403);
    assert.deepEqual(await foreign.json(), { error: "origin_not_allowed" });
    assert.equal(companion.status, 200);
  });

  test("a failed token write rolls back the new device so no orphan remains", async () => {
    const h = harness();
    const code = await issueCode(h);

    h.store.failTokenInsert = true;

    await assert.rejects(handleDevicePair(complete(goodBody(code)), h.deps), /simulated outage/);
    assert.equal(h.store.devices.length, 0);
    assert.equal(h.store.tokens.length, 0);
  });
});

describe("routing and methods", () => {
  test("unknown paths are 404 and wrong methods are 405", async () => {
    const h = harness();
    const unknown = await handleDevicePair(new Request(`${BASE}/rotate`, { method: "POST" }), h.deps);
    const wrongMethod = await handleDevicePair(new Request(`${BASE}/complete`, { method: "GET" }), h.deps);

    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), { error: "not_found" });
    assert.equal(wrongMethod.status, 405);
    assert.deepEqual(await wrongMethod.json(), { error: "method_not_allowed" });
  });

  test("error bodies are only the stable code, with no stack trace", async () => {
    const h = harness();
    const response = await handleDevicePair(complete(goodBody("999998")), h.deps);
    const body = (await response.json()) as Record<string, unknown>;

    assert.deepEqual(Object.keys(body), ["error"]);
    assert.equal(JSON.stringify(body).includes("at "), false);
  });

  test("codeHash binds the code to its salt, so one salt cannot verify another salt's code", async () => {
    const a = await codeHash("a".repeat(32), "123456");
    const b = await codeHash("b".repeat(32), "123456");

    assert.notEqual(a, b);
  });
});
