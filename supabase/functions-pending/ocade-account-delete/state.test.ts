/**
 * State-machine and purge-stub tests for ocade-account-delete. Run with:
 *   node --test supabase/functions-pending/ocade-account-delete/state.test.ts
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { applyRequest, GRACE_MS, isPurgeDue, isRecentAuth, purgeAfter, RECENT_AUTH_MS, refusalFor } from "./state.ts";
import { purgeDueAccounts, type PendingAccount } from "./purge.ts";

const T0 = new Date("2026-12-09T12:00:00.000Z");
const hours = (n: number) => n * 60 * 60 * 1000;
const at = (ms: number) => new Date(T0.getTime() + ms);

describe("request transition", () => {
  test("an active account moves to deletion_requested at the request time", () => {
    const next = applyRequest({ kind: "active" }, T0);

    assert.deepEqual(next, { kind: "deletion_requested", requestedAt: T0 });
  });

  test("a repeat request keeps the first time, so the purge cannot be pushed out", () => {
    const first = applyRequest({ kind: "active" }, T0);
    const again = applyRequest(first, at(hours(5)));

    assert.equal(again, first);
    assert.equal((again as { requestedAt: Date }).requestedAt.getTime(), T0.getTime());
  });
});

describe("grace period", () => {
  test("the purge time is exactly twenty-four hours after the request", () => {
    assert.equal(GRACE_MS, hours(24));
    assert.equal(purgeAfter(T0).getTime(), T0.getTime() + hours(24));
  });

  test("nothing is due one millisecond before the grace period ends", () => {
    assert.equal(isPurgeDue(T0, at(hours(24) - 1)), false);
  });

  test("the purge is due exactly at the boundary and after it", () => {
    assert.equal(isPurgeDue(T0, at(hours(24))), true);
    assert.equal(isPurgeDue(T0, at(hours(48))), true);
  });
});

describe("recent sign-in window", () => {
  test("the window is five minutes, and the constant is in code", () => {
    assert.equal(RECENT_AUTH_MS, 5 * 60 * 1000);
  });

  test("a proof at the edge of the window is fresh, and one millisecond past it is stale", () => {
    assert.equal(isRecentAuth(at(0), at(RECENT_AUTH_MS)), true);
    assert.equal(isRecentAuth(at(0), at(RECENT_AUTH_MS + 1)), false);
  });

  test("a proof in the future is not fresh, and no proof is not fresh", () => {
    assert.equal(isRecentAuth(at(1000), at(0)), false);
    assert.equal(isRecentAuth(null, at(0)), false);
  });
});

describe("refusals from the request function", () => {
  test("each known SQLSTATE detail maps to its refusal", () => {
    assert.equal(refusalFor("authentication_required"), "unauthenticated");
    assert.equal(refusalFor("factor_required"), "second_factor_required");
    assert.equal(refusalFor("reauthentication_required"), "reauthentication_required");
    assert.equal(refusalFor("profile_missing"), "profile_missing");
  });

  test("anything else, including inherited property names, is a plain failure", () => {
    for (const detail of [undefined, null, "", "something_new", "constructor", "__proto__", "toString"]) {
      assert.equal(refusalFor(detail), "failed", String(detail));
    }
  });
});

describe("purge stub", () => {
  function accounts(list: PendingAccount[]) {
    const pending = [...list];
    const deleted: string[] = [];

    return {
      deleted,
      deps: {
        now: () => new Date(T0),
        async listRequested() {
          return pending.map((account) => ({ ...account }));
        },
        async deleteAuthUser(userId: string) {
          if (userId === "fail-me") {throw new Error("auth outage");}
          deleted.push(userId);
          pending.splice(pending.findIndex((account) => account.userId === userId), 1);
        },
      },
    };
  }

  test("deletes only accounts whose grace period has elapsed, including the exact boundary", async () => {
    const fixture = accounts([
      { userId: "due-long-ago", requestedAt: new Date(T0.getTime() - hours(25)) },
      { userId: "not-yet", requestedAt: new Date(T0.getTime() - hours(1)) },
      { userId: "due-at-boundary", requestedAt: new Date(T0.getTime() - hours(24)) },
    ]);

    const report = await purgeDueAccounts(fixture.deps);

    assert.deepEqual(report, { purged: 2, failed: 0, skipped: 1 });
    assert.deepEqual(fixture.deleted, ["due-long-ago", "due-at-boundary"]);
  });

  test("one failed deletion is counted and the rest still run", async () => {
    const fixture = accounts([
      { userId: "fail-me", requestedAt: new Date(T0.getTime() - hours(30)) },
      { userId: "ok", requestedAt: new Date(T0.getTime() - hours(30)) },
    ]);

    const report = await purgeDueAccounts(fixture.deps);

    assert.deepEqual(report, { purged: 1, failed: 1, skipped: 0 });
    assert.deepEqual(fixture.deleted, ["ok"]);
  });

  test("a second run does nothing once the accounts are gone", async () => {
    const fixture = accounts([{ userId: "ok", requestedAt: new Date(T0.getTime() - hours(30)) }]);

    await purgeDueAccounts(fixture.deps);
    const second = await purgeDueAccounts(fixture.deps);

    assert.deepEqual(second, { purged: 0, failed: 0, skipped: 0 });
    assert.deepEqual(fixture.deleted, ["ok"]);
  });

  test("an empty queue is an empty report", async () => {
    const fixture = accounts([]);

    assert.deepEqual(await purgeDueAccounts(fixture.deps), { purged: 0, failed: 0, skipped: 0 });
  });
});
