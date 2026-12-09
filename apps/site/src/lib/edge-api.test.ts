import { describe, expect, it } from "vitest";
import type { DeviceTaskStatus } from "./contracts";
import { EdgeError, type EdgeTarget } from "./edge";
import {
  checkDevicePaused,
  claimTask,
  deleteAccount,
  InvalidInputError,
  listQueuedTasks,
  startDevicePairing,
  updateTaskStatus,
} from "./edge-api";

const BASE = "https://p.supabase.co/";
const TASK_ID = "11111111-2222-4333-8444-555555555555";

interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeTarget(respond: (call: Recorded) => { status: number; body?: unknown }) {
  const calls: Recorded[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = { ...(init?.headers as Record<string, string>) };
    const call: Recorded = {
      url: String(input),
      method: init?.method ?? "GET",
      headers,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const answer = respond(call);
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  const target: EdgeTarget = { baseUrl: BASE, publishableKey: "sb_publishable_test", fetchImpl };
  return { target, calls };
}

function expectNoServiceKey(call: Recorded): void {
  expect(JSON.stringify(call.headers)).not.toMatch(/sb_secret_|service_role/);
}

const FUTURE = new Date(Date.now() + 10 * 60 * 1000).toISOString();

describe("startDevicePairing", () => {
  it("asks for a code with the user's JWT and the publishable key", async () => {
    const { target, calls } = fakeTarget(() => ({ status: 200, body: { code: "482915", expires_at: FUTURE } }));
    const pairing = await startDevicePairing(target, "user-jwt");

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://p.supabase.co/functions/v1/ocade-device-pair/start");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].headers.Authorization).toBe("Bearer user-jwt");
    expect(calls[0].headers.apikey).toBe("sb_publishable_test");
    expect(calls[0].body).toBeUndefined();
    expectNoServiceKey(calls[0]);
    expect(pairing.code).toBe("482915");
    expect(pairing.expiresAt.toISOString()).toBe(FUTURE);
  });

  it("surfaces a 401 as its enumerated code, without the body text", async () => {
    const { target } = fakeTarget(() => ({ status: 401, body: { error: "authentication_required" } }));
    const failure = await startDevicePairing(target, "expired").catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(EdgeError);
    expect((failure as EdgeError).status).toBe(401);
    expect((failure as EdgeError).code).toBe("authentication_required");
  });

  it("rejects an answer whose code is not six digits", async () => {
    const { target } = fakeTarget(() => ({ status: 200, body: { code: "12", expires_at: FUTURE } }));
    await expect(startDevicePairing(target, "user-jwt")).rejects.toThrow("unexpected answer");
  });
});

describe("device task client", () => {
  it("lists queued tasks with the device token as the bearer", async () => {
    const { target, calls } = fakeTarget(() => ({
      status: 200,
      body: { tasks: [{ id: TASK_ID, capability: "files", prompt: "p", created_at: "2026-01-01T00:00:00Z" }] },
    }));
    const tasks = await listQueuedTasks(target, "device-token");
    expect(tasks).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url).toBe("https://p.supabase.co/functions/v1/ocade-device-tasks/tasks");
    expect(calls[0].headers.Authorization).toBe("Bearer device-token");
    expect(calls[0].headers.apikey).toBe("sb_publishable_test");
    expectNoServiceKey(calls[0]);
  });

  it("treats a 409 claim as lost, not as an error", async () => {
    const { target } = fakeTarget(() => ({ status: 409, body: { claimed: false } }));
    await expect(claimTask(target, "device-token", TASK_ID)).resolves.toBe(false);
  });

  it("returns true only when the server says this call won the claim", async () => {
    const { target, calls } = fakeTarget(() => ({ status: 200, body: { claimed: true } }));
    await expect(claimTask(target, "device-token", TASK_ID)).resolves.toBe(true);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url).toMatch(new RegExp(`/ocade-device-tasks/tasks/${TASK_ID}/claim$`));
  });

  it("rejects a task id that is not a UUID before sending it into the URL", async () => {
    const { target, calls } = fakeTarget(() => ({ status: 200, body: { claimed: true } }));
    await expect(claimTask(target, "device-token", "../../etc")).rejects.toBeInstanceOf(InvalidInputError);
    expect(calls).toHaveLength(0);
  });

  it("refuses a status the device may not set, and an over-long reason", async () => {
    const { target, calls } = fakeTarget(() => ({ status: 200, body: {} }));
    await expect(
      updateTaskStatus(target, "t", TASK_ID, "queued" as unknown as DeviceTaskStatus),
    ).rejects.toBeInstanceOf(InvalidInputError);
    await expect(updateTaskStatus(target, "t", TASK_ID, "failed", "x".repeat(501))).rejects.toBeInstanceOf(
      InvalidInputError,
    );
    expect(calls).toHaveLength(0);
  });

  it("patches the status and optional reason", async () => {
    const { target, calls } = fakeTarget(() => ({ status: 200, body: { id: TASK_ID, status: "failed" } }));
    await updateTaskStatus(target, "device-token", TASK_ID, "failed", "tool crashed");
    expect(calls[0].method).toBe("PATCH");
    expect(calls[0].body).toEqual({ status: "failed", reason: "tool crashed" });
    expect(calls[0].headers.Authorization).toBe("Bearer device-token");
  });

  it("surfaces a 409 status_locked as an error the caller can treat as final", async () => {
    const { target } = fakeTarget(() => ({ status: 409, body: { error: "status_locked" } }));
    const failure = await updateTaskStatus(target, "t", TASK_ID, "completed").catch((err: unknown) => err);
    expect((failure as EdgeError).code).toBe("status_locked");
  });

  it("reads the pause switch with a POST to pause-check", async () => {
    const { target, calls } = fakeTarget(() => ({ status: 200, body: { paused: true } }));
    await expect(checkDevicePaused(target, "device-token")).resolves.toBe(true);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url).toMatch(/\/ocade-device-tasks\/pause-check$/);
  });
});

describe("deleteAccount", () => {
  it("sends the user's access token and the exact confirmation, and accepts the 202 answer", async () => {
    const purge = "2026-12-10T10:00:00.000Z";
    const { target, calls } = fakeTarget(() => ({
      status: 202,
      body: { status: "deletion_scheduled", deletion_requested_at: "2026-12-09T10:00:00.000Z", purge_after: purge },
    }));
    const scheduled = await deleteAccount(target, "user-jwt");
    expect(calls[0].url).toBe("https://p.supabase.co/functions/v1/ocade-account-delete");
    expect(calls[0].headers.Authorization).toBe("Bearer user-jwt");
    expect(calls[0].body).toEqual({ confirmation: "DELETE" });
    expectNoServiceKey(calls[0]);
    expect(scheduled.purgeAfter.toISOString()).toBe(purge);
  });

  it("does not resolve unless the server confirms the deletion is scheduled", async () => {
    const { target } = fakeTarget(() => ({ status: 202, body: { status: "queued" } }));
    await expect(deleteAccount(target, "user-jwt")).rejects.toThrow("not confirmed");
  });

  it("maps a 403 second_factor_required to a code the page can recover from", async () => {
    const { target } = fakeTarget(() => ({ status: 403, body: { error: "second_factor_required" } }));
    const failure = await deleteAccount(target, "user-jwt").catch((err: unknown) => err);
    expect((failure as EdgeError).status).toBe(403);
    expect((failure as EdgeError).code).toBe("second_factor_required");
  });

  it("maps a 500 delete_failed to a rejection the page can show", async () => {
    const { target } = fakeTarget(() => ({ status: 500, body: { error: "delete_failed" } }));
    const failure = await deleteAccount(target, "user-jwt").catch((err: unknown) => err);
    expect((failure as EdgeError).code).toBe("delete_failed");
  });
});
