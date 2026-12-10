/**
 * Behaviour tests for ocade-account-delete through handleAccountDelete. The in-memory account store
 * mirrors ocade_request_account_deletion: it checks the second factor, marks the profile with an
 * idempotent timestamp, and revokes devices. Run with:
 *   node --test supabase/functions-pending/ocade-account-delete/handler.test.ts
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { handleAccountDelete, type DeletionDeps, type RequestOutcome } from "./handler.ts";
import type { PurgeReport } from "./purge.ts";
import { applyRequest, purgeAfter, RECENT_AUTH_MS, refusalFor, type AccountState } from "./state.ts";

const SITE = "https://ocade.in";
const BASE = "https://project.example.test/functions/v1/ocade-account-delete";
const START = "2026-12-09T12:00:00.000Z";
const USER = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const TOKEN = "fake-user-access-token-for-tests-only";
const OTHER_TOKEN = "fake-other-access-token-for-tests-only";
const SERVICE_KEY = "fake-platform-secret-key-for-tests-only";
const PUBLISHABLE_KEY = "fake-platform-publishable-key-for-tests-only";
const HOUR = 60 * 60 * 1000;
const SECOND = 1000;

interface Account {
  state: AccountState;
  devicesRevoked: boolean;
  providerKey: boolean;
}

class MemoryAccounts {
  accounts = new Map<string, Account>([
    [USER, { state: { kind: "active" }, devicesRevoked: false, providerKey: true }],
    [OTHER, { state: { kind: "active" }, devicesRevoked: false, providerKey: true }],
  ]);
  tokens = new Map([[TOKEN, USER], [OTHER_TOKEN, OTHER]]);
  clock = { now: new Date(START) };
  /** The sign-in proof on the caller's token. Starts fresh. Null models a token with no amr claim. */
  lastProof: Date | null = new Date(START);
  /** Set to simulate a session without a recent second factor. */
  factorMissing = false;
  reauthNeeded = false;
  failSessions = false;
  failKeys = false;
  sessionsEnded: string[] = [];
  rpcCalls = 0;
  purgeCalls = 0;
  purgeReport: PurgeReport = { purged: 0, failed: 0, skipped: 0 };
  purgeThrows = false;

  /** The request function, as the SQL performs it, with the detail the SQLSTATE would carry. */
  rpc(token: string): { date: Date } | { detail: string } {
    this.rpcCalls++;
    const userId = this.tokens.get(token);

    if (!userId) {return { detail: "authentication_required" };}
    if (this.factorMissing) {return { detail: "factor_required" };}
    if (this.reauthNeeded) {return { detail: "reauthentication_required" };}

    const account = this.accounts.get(userId);

    if (!account) {return { detail: "profile_missing" };}
    account.state = applyRequest(account.state, this.clock.now);
    account.devicesRevoked = true;

    return { date: (account.state as { requestedAt: Date }).requestedAt };
  }
}

function deps(store: MemoryAccounts): DeletionDeps {
  return {
    async verifyUser(token) {
      const userId = store.tokens.get(token);

      return userId ? { userId, lastProofAt: store.lastProof } : null;
    },
    now: () => store.clock.now,
    async requestDeletion(token): Promise<RequestOutcome> {
      const result = store.rpc(token);

      return "date" in result ? { ok: true, requestedAt: result.date } : { ok: false, refusal: refusalFor(result.detail) };
    },
    async endSessions(token) {
      if (store.failSessions) {throw new Error("session end failed");}
      store.sessionsEnded.push(store.tokens.get(token) ?? "unknown");
    },
    async deleteProviderKey(userId) {
      if (store.failKeys) {throw new Error("provider key delete failed");}
      const account = store.accounts.get(userId);

      if (account) {account.providerKey = false;}
    },
    isServiceKey: (presented) => presented === SERVICE_KEY,
    async purge() {
      store.purgeCalls++;
      if (store.purgeThrows) {throw new Error("list failed");}

      return store.purgeReport;
    },
  };
}

function request(method: string, options: { token?: string | null; apikey?: string; body?: unknown; raw?: string; origin?: string | null } = {}): Request {
  const headers: Record<string, string> = {};
  const token = options.token === undefined ? TOKEN : options.token;
  const origin = options.origin === undefined ? SITE : options.origin;

  if (token) {headers.Authorization = `Bearer ${token}`;}
  if (origin) {headers.Origin = origin;}
  if (options.apikey) {headers.apikey = options.apikey;}
  if (options.body !== undefined || options.raw !== undefined) {headers["Content-Type"] = "application/json";}

  return new Request(BASE, {
    method,
    headers,
    body: options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
  });
}

const CONFIRMED = { confirmation: "DELETE" };

async function run(store: MemoryAccounts, req: Request): Promise<Response> {
  return await handleAccountDelete(req, deps(store));
}

describe("method, origin and sign-in", () => {
  test("OPTIONS answers the preflight with only the site origin and no body", async () => {
    const response = await run(new MemoryAccounts(), request("OPTIONS", { token: null }));

    assert.equal(response.status, 204);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), SITE);
    assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");
  });

  test("anything other than POST is 405", async () => {
    const response = await run(new MemoryAccounts(), request("GET"));

    assert.equal(response.status, 405);
    assert.deepEqual(await response.json(), { error: "method_not_allowed" });
  });

  test("a missing or foreign origin is refused before any work", async () => {
    const store = new MemoryAccounts();
    const none = await run(store, request("POST", { origin: null, body: CONFIRMED }));
    const foreign = await run(store, request("POST", { origin: "https://evil.example", body: CONFIRMED }));

    assert.equal(none.status, 403);
    assert.equal(foreign.status, 403);
    assert.deepEqual(await foreign.json(), { error: "origin_not_allowed" });
    assert.equal(store.rpcCalls, 0);
  });

  test("a missing or invalid JWT is 401 unauthenticated and the account is untouched", async () => {
    const store = new MemoryAccounts();
    const missing = await run(store, request("POST", { token: null, body: CONFIRMED }));
    const invalid = await run(store, request("POST", { token: "fake-not-a-session", body: CONFIRMED }));

    assert.equal(missing.status, 401);
    assert.deepEqual(await missing.json(), { error: "unauthenticated" });
    assert.equal(invalid.status, 401);
    assert.equal(store.rpcCalls, 0);
    assert.equal(store.accounts.get(USER)!.state.kind, "active");
  });
});

describe("recent sign-in", () => {
  test("a sign-in proof exactly five minutes old is accepted", async () => {
    const store = new MemoryAccounts();

    store.lastProof = new Date(store.clock.now.getTime() - RECENT_AUTH_MS);
    const response = await run(store, request("POST", { body: CONFIRMED }));

    assert.equal(response.status, 202);
    assert.equal(store.accounts.get(USER)!.state.kind, "deletion_requested");
  });

  test("a sign-in proof one second older than five minutes is 403 reauthentication_required with no side effects", async () => {
    const store = new MemoryAccounts();

    store.lastProof = new Date(store.clock.now.getTime() - RECENT_AUTH_MS - SECOND);
    const response = await run(store, request("POST", { body: CONFIRMED }));

    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "reauthentication_required" });
    assert.equal(store.rpcCalls, 0, "the request function is not called");
    assert.equal(store.accounts.get(USER)!.state.kind, "active");
    assert.equal(store.accounts.get(USER)!.providerKey, true);
    assert.deepEqual(store.sessionsEnded, []);
  });

  test("a token with no proof claim is refused, not treated as fresh", async () => {
    const store = new MemoryAccounts();

    store.lastProof = null;
    const response = await run(store, request("POST", { body: CONFIRMED }));

    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "reauthentication_required" });
    assert.equal(store.rpcCalls, 0);
  });

  test("a proof stamped after now is refused", async () => {
    const store = new MemoryAccounts();

    store.lastProof = new Date(store.clock.now.getTime() + 60 * SECOND);
    const response = await run(store, request("POST", { body: CONFIRMED }));

    assert.equal(response.status, 403);
    assert.equal(store.rpcCalls, 0);
  });

  test("a stale proof stays stale on a retry", async () => {
    const store = new MemoryAccounts();
    const proof = new Date(store.clock.now.getTime());

    store.lastProof = proof;
    store.clock.now = new Date(proof.getTime() + RECENT_AUTH_MS + SECOND);

    assert.equal((await run(store, request("POST", { body: CONFIRMED }))).status, 403);
    assert.equal((await run(store, request("POST", { body: CONFIRMED }))).status, 403);
    assert.equal(store.rpcCalls, 0);
  });
});

describe("confirmation", () => {
  test("anything but the exact word DELETE is refused, and nothing is marked", async () => {
    const cases: [string, Request][] = [
      ["no body", request("POST")],
      ["empty object", request("POST", { body: {} })],
      ["lower case", request("POST", { body: { confirmation: "delete" } })],
      ["trailing space", request("POST", { body: { confirmation: "DELETE " } })],
      ["boolean", request("POST", { body: { confirmation: true } })],
    ];

    for (const [label, req] of cases) {
      const store = new MemoryAccounts();
      const response = await run(store, req);

      assert.equal(response.status, 400, label);
      assert.deepEqual(await response.json(), { error: "confirmation_required" }, label);
      assert.equal(store.rpcCalls, 0, label);
    }
  });

  test("a body that is not JSON is invalid_request, and an oversized one is 413", async () => {
    const store = new MemoryAccounts();
    const notJson = await run(store, request("POST", { raw: "{nope" }));
    const big = await run(store, request("POST", { raw: JSON.stringify({ confirmation: "DELETE", pad: "x".repeat(5000) }) }));

    assert.equal(notJson.status, 400);
    assert.deepEqual(await notJson.json(), { error: "invalid_request" });
    assert.equal(big.status, 413);
    assert.equal(store.rpcCalls, 0);
  });
});

describe("the request step", () => {
  test("a confirmed request is 202 with the time the grace period ends", async () => {
    const store = new MemoryAccounts();
    const response = await run(store, request("POST", { body: CONFIRMED }));
    const body = (await response.json()) as { status: string; deletion_requested_at: string; purge_after: string };

    assert.equal(response.status, 202);
    assert.equal(body.status, "deletion_scheduled");
    assert.equal(body.deletion_requested_at, store.clock.now.toISOString());
    assert.equal(body.purge_after, purgeAfter(store.clock.now).toISOString());
    assert.equal(Date.parse(body.purge_after) - Date.parse(body.deletion_requested_at), 24 * HOUR);
  });

  test("the request ends the user's sessions, revokes devices and deletes the provider key", async () => {
    const store = new MemoryAccounts();

    await run(store, request("POST", { body: CONFIRMED }));
    const account = store.accounts.get(USER)!;

    assert.equal(account.state.kind, "deletion_requested");
    assert.equal(account.devicesRevoked, true);
    assert.equal(account.providerKey, false);
    assert.deepEqual(store.sessionsEnded, [USER]);
  });

  test("the user id comes from the verified token, never from the body", async () => {
    const store = new MemoryAccounts();

    await run(store, request("POST", { body: { confirmation: "DELETE", user_id: OTHER } }));

    assert.equal(store.accounts.get(USER)!.state.kind, "deletion_requested");
    assert.equal(store.accounts.get(OTHER)!.state.kind, "active");
    assert.equal(store.accounts.get(OTHER)!.providerKey, true);
    assert.deepEqual(store.sessionsEnded, [USER]);
  });

  test("a repeat request returns the original time, even after hours have passed", async () => {
    const store = new MemoryAccounts();
    const first = (await (await run(store, request("POST", { body: CONFIRMED }))).json()) as { deletion_requested_at: string };

    store.clock.now = new Date(store.clock.now.getTime() + 5 * HOUR);
    store.lastProof = new Date(store.clock.now.getTime());
    const second = await run(store, request("POST", { body: CONFIRMED }));
    const body = (await second.json()) as { deletion_requested_at: string; purge_after: string };

    assert.equal(second.status, 202);
    assert.equal(body.deletion_requested_at, first.deletion_requested_at);
    assert.equal(Date.parse(body.purge_after), Date.parse(first.deletion_requested_at) + 24 * HOUR);
  });
});

describe("the recent second-factor gate", () => {
  test("a user with a factor enrolled but no recent proof is 403 second_factor_required, with no side effects", async () => {
    const store = new MemoryAccounts();

    store.factorMissing = true;
    const response = await run(store, request("POST", { body: CONFIRMED }));

    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "second_factor_required" });
    assert.equal(store.accounts.get(USER)!.state.kind, "active");
    assert.equal(store.accounts.get(USER)!.providerKey, true);
    assert.deepEqual(store.sessionsEnded, []);
  });

  test("a stale proof from the request function is 403 reauthentication_required", async () => {
    const store = new MemoryAccounts();

    store.reauthNeeded = true;
    const response = await run(store, request("POST", { body: CONFIRMED }));

    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "reauthentication_required" });
    assert.equal(store.accounts.get(USER)!.state.kind, "active");
  });

  test("an account with no profile is 409 profile_missing", async () => {
    const store = new MemoryAccounts();

    store.accounts.delete(USER);
    const response = await run(store, request("POST", { body: CONFIRMED }));

    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "profile_missing" });
  });

  test("an unexpected database failure is 500 delete_failed with no detail", async () => {
    const store = new MemoryAccounts();
    const failing: DeletionDeps = {
      ...deps(store),
      async requestDeletion(): Promise<RequestOutcome> {
        return { ok: false, refusal: refusalFor("something_unknown") };
      },
    };
    const response = await handleAccountDelete(request("POST", { body: CONFIRMED }), failing);

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "delete_failed" });
  });
});

describe("retry after a partial failure", () => {
  test("a failed session end is 500 delete_failed; a retry completes and keeps the original time", async () => {
    const store = new MemoryAccounts();

    const originalAt = store.clock.now.toISOString();

    store.failSessions = true;
    const failed = await run(store, request("POST", { body: CONFIRMED }));

    assert.equal(failed.status, 500);
    assert.deepEqual(await failed.json(), { error: "delete_failed" });
    assert.equal(store.accounts.get(USER)!.providerKey, true, "keys are not deleted before the sessions end");

    store.failSessions = false;
    store.clock.now = new Date(store.clock.now.getTime() + HOUR);
    store.lastProof = new Date(store.clock.now.getTime());
    const retried = await run(store, request("POST", { body: CONFIRMED }));
    const body = (await retried.json()) as { deletion_requested_at: string };

    assert.equal(retried.status, 202);
    assert.equal(body.deletion_requested_at, originalAt, "the retry keeps the first request time");
    assert.equal(store.accounts.get(USER)!.providerKey, false);
  });

  test("a failed provider key delete is 500 delete_failed; a retry removes the key", async () => {
    const store = new MemoryAccounts();

    store.failKeys = true;
    const failed = await run(store, request("POST", { body: CONFIRMED }));

    assert.equal(failed.status, 500);
    assert.equal(store.accounts.get(USER)!.providerKey, true);

    store.failKeys = false;
    const retried = await run(store, request("POST", { body: CONFIRMED }));

    assert.equal(retried.status, 202);
    assert.equal(store.accounts.get(USER)!.providerKey, false);
  });

  test("the response never contains the token, the user id or an error message from a step", async () => {
    const store = new MemoryAccounts();

    store.failKeys = true;
    const text = await (await run(store, request("POST", { body: CONFIRMED }))).text();

    assert.equal(text.includes(TOKEN), false);
    assert.equal(text.includes(USER), false);
    assert.equal(text.includes("provider key delete failed"), false);
  });
});

describe("the purge route", () => {
  test("the platform secret key runs the purge and returns the counts, without touching any user", async () => {
    const store = new MemoryAccounts();

    store.purgeReport = { purged: 2, failed: 0, skipped: 1 };
    const response = await run(store, request("POST", { token: null, origin: null, apikey: SERVICE_KEY }));

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "purge_complete", purged: 2, failed: 0, skipped: 1 });
    assert.equal(store.purgeCalls, 1);
    assert.equal(store.rpcCalls, 0);
    assert.deepEqual(store.sessionsEnded, []);
  });

  test("a failed deletion is 500 purge_incomplete with the counts, so the scheduler alerts and the account stays due", async () => {
    const store = new MemoryAccounts();

    store.purgeReport = { purged: 1, failed: 1, skipped: 0 };
    const response = await run(store, request("POST", { token: null, origin: null, apikey: SERVICE_KEY }));

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "purge_incomplete", purged: 1, failed: 1, skipped: 0 });
  });

  test("a purge that cannot list accounts is 500 purge_failed, with no detail", async () => {
    const store = new MemoryAccounts();

    store.purgeThrows = true;
    const response = await run(store, request("POST", { token: null, origin: null, apikey: SERVICE_KEY }));
    const text = await response.text();

    assert.equal(response.status, 500);
    assert.deepEqual(JSON.parse(text), { error: "purge_failed" });
    assert.equal(text.includes("list failed"), false, "the thrown message is not returned");
  });

  test("a wrong or publishable key is not the purge caller: with no user token it is 401 and nothing is purged", async () => {
    const store = new MemoryAccounts();
    const response = await run(store, request("POST", { token: null, apikey: PUBLISHABLE_KEY, body: CONFIRMED }));

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "unauthenticated" });
    assert.equal(store.purgeCalls, 0);
  });

  test("an empty apikey header is not the purge caller", async () => {
    const store = new MemoryAccounts();
    const req = new Request(BASE, { method: "POST", headers: { apikey: "", Origin: SITE } });
    const response = await run(store, req);

    assert.equal(response.status, 401);
    assert.equal(store.purgeCalls, 0);
  });

  test("the purge route is POST only", async () => {
    const store = new MemoryAccounts();
    const response = await run(store, request("GET", { token: null, origin: null, apikey: SERVICE_KEY }));

    assert.equal(response.status, 405);
    assert.equal(store.purgeCalls, 0);
  });
});
