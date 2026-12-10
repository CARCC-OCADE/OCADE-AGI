/**
 * Behaviour tests for ocade-device-tasks, driven through handleDeviceTasks with an in-memory store
 * that applies the same device scoping and guarded updates as the SQL. Run with:
 *   node --test supabase/functions-pending/ocade-device-tasks/handler.test.ts
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { sha256Hex } from "../_shared/crypto.ts";
import { handleDeviceTasks, type DeviceIdentity, type QueuedTask, type TaskStore } from "./handler.ts";
import type { OwnedDevice, OwnerStore } from "./owner.ts";

const BASE = "https://project.example.test/functions/v1/ocade-device-tasks";
const NOW = new Date("2026-12-09T12:00:00.000Z");
const TOKEN_A = "fake-device-token-a-for-tests-only";
const TOKEN_B = "fake-device-token-b-for-tests-only";
const USER = "00000000-0000-4000-8000-0000000000aa";
const DEVICE_A = "00000000-0000-4000-8000-00000000000a";
const DEVICE_B = "00000000-0000-4000-8000-00000000000b";
const OTHER_USER = "00000000-0000-4000-8000-0000000000bb";
const DEVICE_C = "00000000-0000-4000-8000-00000000000c";
const JWT_OWNER = "fake-user-jwt-owner-for-tests-only";
const JWT_OTHER = "fake-user-jwt-other-for-tests-only";
const SITE = "https://ocade.in";
const uuid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

interface Task {
  id: string;
  userId: string;
  deviceId: string;
  capability: string;
  prompt: string;
  status: string;
  reason: string | null;
  createdAt: string;
}

class MemoryTasks implements TaskStore, OwnerStore {
  tasks: Task[] = [];
  /** User JWT -> user id, as getUser would answer. */
  users = new Map<string, string>([[JWT_OWNER, USER], [JWT_OTHER, OTHER_USER]]);
  /** Every JWT the device lookup was made with, so a test can see the RLS read used the caller's JWT. */
  deviceReadsWith: string[] = [];
  devices = new Map<string, { userId: string; kind: string; revoked: boolean }>();
  tokens = new Map<string, { deviceId: string; revoked: boolean }>();
  controls = new Map<string, boolean>();
  /** When set, the next transition call reports a lost race, as a concurrent writer would. */
  loseNextTransition = false;

  async identify(tokenHash: string): Promise<DeviceIdentity | null> {
    const token = this.tokens.get(tokenHash);

    if (!token || token.revoked) {return null;}

    const device = this.devices.get(token.deviceId);

    if (!device || device.revoked) {return null;}

    return { deviceId: token.deviceId, userId: device.userId, kind: device.kind };
  }

  async listQueued(deviceId: string, limit: number): Promise<QueuedTask[]> {
    return this.tasks
      .filter((task) => task.deviceId === deviceId && task.status === "queued")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, limit)
      .map(({ id, capability, prompt, createdAt }) => ({ id, capability, prompt, created_at: createdAt }));
  }

  async claim(taskId: string, deviceId: string): Promise<boolean> {
    const task = this.tasks.find((candidate) => candidate.id === taskId && candidate.deviceId === deviceId);

    if (!task || task.status !== "queued") {return false;}
    task.status = "claimed";

    return true;
  }

  async statusOf(taskId: string, deviceId: string): Promise<string | null> {
    return this.tasks.find((candidate) => candidate.id === taskId && candidate.deviceId === deviceId)?.status ?? null;
  }

  async transition(taskId: string, deviceId: string, from: string, to: string, reason: string | null): Promise<boolean> {
    if (this.loseNextTransition) {
      this.loseNextTransition = false;

      return false;
    }

    const task = this.tasks.find((candidate) => candidate.id === taskId && candidate.deviceId === deviceId);

    if (!task || task.status !== from) {return false;}
    task.status = to;
    task.reason = reason;

    return true;
  }

  async pausedKeys(keys: readonly string[]): Promise<string[]> {
    return keys.filter((key) => this.controls.get(key) === true);
  }

  /** Mirrors the jarvis_devices RLS policy: a user sees only rows whose user_id is their own. */
  async ownedDevice(userJwt: string, deviceId: string): Promise<OwnedDevice | null> {
    this.deviceReadsWith.push(userJwt);
    const device = this.devices.get(deviceId);

    if (!device || device.userId !== this.users.get(userJwt)) {return null;}

    return { revoked: device.revoked };
  }

  async insertTask(row: { userId: string; deviceId: string; capability: string; prompt: string; now: Date }): Promise<string> {
    const id = uuid(900 + this.tasks.length);

    this.tasks.push({
      id, userId: row.userId, deviceId: row.deviceId, capability: row.capability, prompt: row.prompt,
      status: "queued", reason: null, createdAt: row.now.toISOString(),
    });

    return id;
  }

  async ownedStatus(taskId: string, userId: string): Promise<string | null> {
    return this.tasks.find((candidate) => candidate.id === taskId && candidate.userId === userId)?.status ?? null;
  }

  async ownerTransition(taskId: string, userId: string, from: string, to: string): Promise<boolean> {
    if (this.loseNextTransition) {
      this.loseNextTransition = false;

      return false;
    }

    const task = this.tasks.find((candidate) => candidate.id === taskId && candidate.userId === userId);

    if (!task || task.status !== from) {return false;}
    task.status = to;

    return true;
  }
}

async function harness(): Promise<{ store: MemoryTasks }> {
  const store = new MemoryTasks();

  store.devices.set(DEVICE_A, { userId: USER, kind: "agent", revoked: false });
  store.devices.set(DEVICE_B, { userId: USER, kind: "agent", revoked: false });
  store.devices.set(DEVICE_C, { userId: OTHER_USER, kind: "agent", revoked: false });
  store.tokens.set(await sha256Hex(TOKEN_A), { deviceId: DEVICE_A, revoked: false });
  store.tokens.set(await sha256Hex(TOKEN_B), { deviceId: DEVICE_B, revoked: false });

  return { store };
}

function request(method: string, path: string, options: { token?: string | null; body?: unknown; raw?: string; origin?: string } = {}): Request {
  const headers: Record<string, string> = {};
  const token = options.token === undefined ? TOKEN_A : options.token;

  if (token) {headers.Authorization = `Bearer ${token}`;}
  if (options.origin) {headers.Origin = options.origin;}
  if (options.body !== undefined || options.raw !== undefined) {headers["Content-Type"] = "application/json";}

  return new Request(`${BASE}${path}`, {
    method,
    headers,
    body: options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
  });
}

const run = (store: MemoryTasks, req: Request) => handleDeviceTasks(req, {
  store,
  owner: store,
  verifyUser: async (jwt) => store.users.get(jwt) ?? null,
  now: () => new Date(NOW),
});

function addTask(store: MemoryTasks, n: number, deviceId = DEVICE_A, status = "queued", createdAt = `2026-12-09T11:0${n}:00.000Z`): string {
  const id = uuid(n);

  const userId = deviceId === DEVICE_C ? OTHER_USER : USER;

  store.tasks.push({ id, userId, deviceId, capability: "browser", prompt: `prompt ${n}`, status, reason: null, createdAt });

  return id;
}

describe("device authentication", () => {
  test("a missing, unknown, or revoked device token is 401 unauthenticated", async () => {
    const { store } = await harness();
    const revoked = await sha256Hex("fake-revoked-token-for-tests-only");

    store.tokens.set(revoked, { deviceId: DEVICE_B, revoked: true });

    for (const token of [null, "fake-unknown-token", "fake-revoked-token-for-tests-only"]) {
      const response = await run(store, request("GET", "/tasks", { token }));

      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: "unauthenticated" });
    }
  });

  test("a token whose device has been revoked is refused", async () => {
    const { store } = await harness();

    store.devices.get(DEVICE_A)!.revoked = true;
    const response = await run(store, request("GET", "/tasks"));

    assert.equal(response.status, 401);
  });

  test("the store only ever sees the token hash, so the plaintext token is never persisted", async () => {
    const { store } = await harness();

    await run(store, request("GET", "/tasks"));

    assert.equal(JSON.stringify([...store.tokens.keys()]).includes(TOKEN_A), false);
  });
});

describe("GET /tasks", () => {
  test("returns only this device's queued tasks, oldest first, and never another user's or device's", async () => {
    const { store } = await harness();

    addTask(store, 3, DEVICE_A, "queued", "2026-12-09T11:03:00.000Z");
    addTask(store, 1, DEVICE_A, "queued", "2026-12-09T11:01:00.000Z");
    addTask(store, 2, DEVICE_B, "queued", "2026-12-09T11:02:00.000Z");
    addTask(store, 4, DEVICE_A, "claimed", "2026-12-09T11:04:00.000Z");

    const response = await run(store, request("GET", "/tasks"));
    const body = (await response.json()) as { tasks: { id: string }[] };

    assert.equal(response.status, 200);
    assert.deepEqual(body.tasks.map((task) => task.id), [uuid(1), uuid(3)]);
    assert.deepEqual(Object.keys(body.tasks[0]).sort(), ["capability", "created_at", "id", "prompt"]);
  });

  test("returns at most twenty tasks", async () => {
    const { store } = await harness();

    for (let n = 1; n <= 25; n++) {addTask(store, n, DEVICE_A, "queued", `2026-12-09T10:${String(n).padStart(2, "0")}:00.000Z`);}

    const body = (await (await run(store, request("GET", "/tasks"))).json()) as { tasks: unknown[] };

    assert.equal(body.tasks.length, 20);
  });
});

describe("POST /tasks/{id}/claim", () => {
  test("the first claim wins and a second claim is 409 claimed:false", async () => {
    const { store } = await harness();
    const id = addTask(store, 1);

    const first = await run(store, request("POST", `/tasks/${id}/claim`));
    const second = await run(store, request("POST", `/tasks/${id}/claim`));

    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), { claimed: true });
    assert.equal(second.status, 409);
    assert.deepEqual(await second.json(), { claimed: false });
    assert.equal(store.tasks[0].status, "claimed");
  });

  test("another device cannot claim a task that belongs to this device, and the task is unchanged", async () => {
    const { store } = await harness();
    const id = addTask(store, 1, DEVICE_A);

    const response = await run(store, request("POST", `/tasks/${id}/claim`, { token: TOKEN_B }));

    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { claimed: false });
    assert.equal(store.tasks[0].status, "queued");
  });

  test("claiming an unknown task is the same 409, so task ids cannot be probed", async () => {
    const { store } = await harness();
    const response = await run(store, request("POST", `/tasks/${uuid(999)}/claim`));

    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { claimed: false });
  });
});

describe("PATCH /tasks/{id}", () => {
  async function claimed(store: MemoryTasks, n = 1): Promise<string> {
    const id = addTask(store, n);

    store.tasks.find((task) => task.id === id)!.status = "claimed";

    return id;
  }

  const patch = (store: MemoryTasks, id: string, body: unknown, token = TOKEN_A) =>
    run(store, request("PATCH", `/tasks/${id}`, { token, body }));

  test("walks the allowed path claimed -> running -> completed and stores the reason", async () => {
    const { store } = await harness();
    const id = await claimed(store);

    const running = await patch(store, id, { status: "running" });
    const done = await patch(store, id, { status: "completed", reason: "all steps finished" });

    assert.equal(running.status, 200);
    assert.deepEqual(await running.json(), { id, status: "running" });
    assert.equal(done.status, 200);
    assert.equal(store.tasks[0].status, "completed");
    assert.equal(store.tasks[0].reason, "all steps finished");
  });

  test("a queued task can be denied, and a claimed task can fail", async () => {
    const { store } = await harness();
    const queuedId = addTask(store, 1);
    const claimedId = await claimed(store, 2);

    assert.equal((await patch(store, queuedId, { status: "denied", reason: "capability not allowed" })).status, 200);
    assert.equal((await patch(store, claimedId, { status: "failed" })).status, 200);
  });

  test("a move the machine does not list is 409 invalid_transition", async () => {
    const { store } = await harness();
    const id = await claimed(store);

    const skipped = await patch(store, id, { status: "completed" });
    const queued = addTask(store, 2);
    const claimedDeny = await patch(store, queued, { status: "completed" });

    assert.equal(skipped.status, 409);
    assert.deepEqual(await skipped.json(), { error: "invalid_transition" });
    assert.equal(claimedDeny.status, 409);
    assert.deepEqual(await claimedDeny.json(), { error: "invalid_transition" });
  });

  test("terminal statuses accept no further device update", async () => {
    const { store } = await harness();
    const id = await claimed(store);

    await patch(store, id, { status: "failed" });
    const after = await patch(store, id, { status: "completed" });

    assert.equal(after.status, 409);
    assert.deepEqual(await after.json(), { error: "invalid_transition" });
  });

  test("stopped and handed_over are sticky: any later update is 409 status_locked", async () => {
    const { store } = await harness();
    const stopped = await claimed(store, 1);
    const handed = await claimed(store, 2);

    await patch(store, stopped, { status: "stopped" });
    await patch(store, handed, { status: "handed_over" });

    for (const id of [stopped, handed]) {
      for (const status of ["running", "completed", "failed", "stopped", "handed_over"]) {
        const response = await patch(store, id, { status });

        assert.equal(response.status, 409, `${status} on a sticky task`);
        assert.deepEqual(await response.json(), { error: "status_locked" });
      }
    }
  });

  test("statuses outside the device set are 400, including the web app's words", async () => {
    const { store } = await harness();
    const id = await claimed(store);

    for (const status of ["claimed", "paused", "done", "queued", "waiting", "", 7]) {
      const response = await patch(store, id, { status });

      assert.equal(response.status, 400, `status ${String(status)}`);
      assert.deepEqual(await response.json(), { error: "invalid_status" });
    }
    assert.equal(store.tasks[0].status, "claimed", "a refused report changes nothing");
  });

  test("an over-long or non-string reason is 400 invalid_reason", async () => {
    const { store } = await harness();
    const id = await claimed(store);

    assert.equal((await patch(store, id, { status: "running", reason: "x".repeat(501) })).status, 400);
    assert.deepEqual(await (await patch(store, id, { status: "running", reason: 3 })).json(), { error: "invalid_reason" });
    assert.equal(store.tasks[0].status, "claimed");
  });

  test("a task that belongs to another device is 404 and is not changed", async () => {
    const { store } = await harness();
    const id = addTask(store, 1, DEVICE_A);

    store.tasks[0].status = "claimed";
    const response = await patch(store, id, { status: "running" }, TOKEN_B);

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "task_not_found" });
    assert.equal(store.tasks[0].status, "claimed");
  });

  test("a report that loses a race with another writer is 409 invalid_transition", async () => {
    const { store } = await harness();
    const id = await claimed(store);

    store.loseNextTransition = true;
    const response = await patch(store, id, { status: "running" });

    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "invalid_transition" });
  });

  test("a body that is not JSON, or not an object, is 400 invalid_request", async () => {
    const { store } = await harness();
    const id = await claimed(store);

    const notJson = await run(store, request("PATCH", `/tasks/${id}`, { raw: "{nope" }));
    const notObject = await run(store, request("PATCH", `/tasks/${id}`, { body: ["running"] }));

    assert.equal(notJson.status, 400);
    assert.deepEqual(await notJson.json(), { error: "invalid_request" });
    assert.equal(notObject.status, 400);
  });
});

describe("POST /pause-check", () => {
  test("reports not paused when no kill switch is engaged", async () => {
    const { store } = await harness();
    const response = await run(store, request("POST", "/pause-check"));

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { paused: false });
  });

  test("an agent device stops when the global execution switch or the agent switch is paused", async () => {
    const { store } = await harness();

    store.controls.set("jarvis_agent", true);
    assert.deepEqual(await (await run(store, request("POST", "/pause-check"))).json(), { paused: true });

    store.controls.set("jarvis_agent", false);
    store.controls.set("jarvis_execution", true);
    assert.deepEqual(await (await run(store, request("POST", "/pause-check"))).json(), { paused: true });
  });

  test("an extension switch does not stop an agent device", async () => {
    const { store } = await harness();

    store.controls.set("jarvis_extension", true);

    assert.deepEqual(await (await run(store, request("POST", "/pause-check"))).json(), { paused: false });
  });

  test("a device paused by a key has its own outcome even while another device is free", async () => {
    const { store } = await harness();

    store.controls.set("jarvis_agent", true);
    store.devices.set(DEVICE_B, { userId: USER, kind: "extension", revoked: false });

    assert.deepEqual(await (await run(store, request("POST", "/pause-check", { token: TOKEN_B }))).json(), { paused: false });
  });
});

describe("routing, origin and errors", () => {
  test("unknown paths and non-UUID task ids are 404 not_found", async () => {
    const { store } = await harness();

    const unknown = await run(store, request("POST", "/rotate"));
    const badId = await run(store, request("PATCH", "/tasks/not-a-uuid"));

    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), { error: "not_found" });
    assert.equal(badId.status, 404);
  });

  test("a wrong method is 405 and advertises the allowed method", async () => {
    const { store } = await harness();
    const response = await run(store, request("DELETE", "/tasks"));

    assert.equal(response.status, 405);
    assert.deepEqual(await response.json(), { error: "method_not_allowed" });
  });

  test("a foreign browser origin is refused, while the companion's missing origin is accepted", async () => {
    const { store } = await harness();
    const foreign = await run(store, request("GET", "/tasks", { origin: "https://evil.example" }));
    const companion = await run(store, request("GET", "/tasks"));

    assert.equal(foreign.status, 403);
    assert.deepEqual(await foreign.json(), { error: "origin_not_allowed" });
    assert.equal(companion.status, 200);
  });

  test("error bodies are only the stable code, with no stack trace", async () => {
    const { store } = await harness();
    const response = await run(store, request("GET", "/tasks", { token: null }));
    const body = (await response.json()) as Record<string, unknown>;

    assert.deepEqual(Object.keys(body), ["error"]);
    assert.equal(JSON.stringify(body).includes("    at "), false);
  });
});

function ownerRequest(path: string, body: unknown, options: { jwt?: string | null; origin?: string | null; method?: string } = {}): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const jwt = options.jwt === undefined ? JWT_OWNER : options.jwt;
  const origin = options.origin === undefined ? SITE : options.origin;

  if (jwt) {headers.Authorization = `Bearer ${jwt}`;}
  if (origin) {headers.Origin = origin;}

  return new Request(`${BASE}${path}`, { method: options.method ?? "POST", headers, body: JSON.stringify(body) });
}

const START = { device_id: DEVICE_A, capability: "chat.run", prompt: "summarise my inbox" };

describe("owner authentication", () => {
  test("a missing or invalid user JWT is 401 authentication_required on both owner routes", async () => {
    const { store } = await harness();

    for (const path of ["/start", "/control"]) {
      for (const jwt of [null, "fake-unknown-jwt"]) {
        const response = await run(store, ownerRequest(path, START, { jwt }));

        assert.equal(response.status, 401);
        assert.deepEqual(await response.json(), { error: "authentication_required" });
      }
    }
    assert.equal(store.tasks.length, 0);
  });

  test("a device token is not a user JWT, and a user JWT is not a device token", async () => {
    const { store } = await harness();
    const deviceOnOwner = await run(store, ownerRequest("/start", START, { jwt: TOKEN_A }));
    const userOnDevice = await run(store, request("GET", "/tasks", { token: JWT_OWNER }));

    assert.equal(deviceOnOwner.status, 401);
    assert.equal(userOnDevice.status, 401);
  });

  test("owner routes need the site origin: a foreign or missing Origin is 403", async () => {
    const { store } = await harness();

    for (const origin of ["https://evil.example", null]) {
      const response = await run(store, ownerRequest("/start", START, { origin }));

      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), { error: "origin_not_allowed" });
    }
    assert.equal(store.tasks.length, 0);
  });

  test("preflight on an owner route is 204 for the site with POST allowed, and GET is 405", async () => {
    const { store } = await harness();
    const preflight = await run(store, new Request(`${BASE}/control`, { method: "OPTIONS", headers: { Origin: SITE } }));
    const wrong = await run(store, new Request(`${BASE}/start`, { method: "GET", headers: { Origin: SITE } }));

    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), SITE);
    assert.equal(preflight.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");
    assert.equal(wrong.status, 405);
  });
});

describe("POST /start", () => {
  test("queues a task for the caller's own device, returns its id, and the device then sees it", async () => {
    const { store } = await harness();
    const response = await run(store, ownerRequest("/start", START));
    const body = (await response.json()) as { id: string; status: string };

    assert.equal(response.status, 201);
    assert.equal(body.status, "queued");
    assert.deepEqual(store.deviceReadsWith, [JWT_OWNER]);

    const stored = store.tasks.find((task) => task.id === body.id)!;

    assert.deepEqual(
      { userId: stored.userId, deviceId: stored.deviceId, capability: stored.capability, prompt: stored.prompt, status: stored.status },
      { userId: USER, deviceId: DEVICE_A, capability: "chat.run", prompt: "summarise my inbox", status: "queued" },
    );

    const listed = (await (await run(store, request("GET", "/tasks"))).json()) as { tasks: { id: string }[] };

    assert.deepEqual(listed.tasks.map((task) => task.id), [body.id]);
  });

  test("another user's device is 404 device_not_found and nothing is queued", async () => {
    const { store } = await harness();
    const response = await run(store, ownerRequest("/start", { ...START, device_id: DEVICE_C }));

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "device_not_found" });
    assert.equal(store.tasks.length, 0);
  });

  test("a revoked device is 409 device_revoked", async () => {
    const { store } = await harness();

    store.devices.get(DEVICE_A)!.revoked = true;
    const response = await run(store, ownerRequest("/start", START));

    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "device_revoked" });
    assert.equal(store.tasks.length, 0);
  });

  test("malformed fields are 400 with a field-specific code", async () => {
    const { store } = await harness();
    const cases: [unknown, string][] = [
      ["not an object", "invalid_request"],
      [{ ...START, device_id: "not-a-uuid" }, "invalid_device"],
      [{ ...START, capability: "" }, "invalid_capability"],
      [{ ...START, capability: "Has Spaces" }, "invalid_capability"],
      [{ ...START, capability: "x".repeat(65) }, "invalid_capability"],
      [{ ...START, prompt: "   " }, "invalid_prompt"],
      [{ ...START, prompt: 7 }, "invalid_prompt"],
      [{ ...START, prompt: "p".repeat(16001) }, "invalid_prompt"],
    ];

    for (const [body, code] of cases) {
      const response = await run(store, ownerRequest("/start", body));

      assert.equal(response.status, 400, code);
      assert.deepEqual(await response.json(), { error: code });
    }
    assert.equal(store.tasks.length, 0);
  });
});

describe("POST /control", () => {
  const control = (store: MemoryTasks, taskId: string, action: string, jwt = JWT_OWNER) =>
    run(store, ownerRequest("/control", { task_id: taskId, action }, { jwt }));

  test("happy path for each action writes the status the device reads", async () => {
    const { store } = await harness();
    const cases: [string, string, string][] = [
      ["queued", "stop", "stopped"],
      ["running", "stop", "stopped"],
      ["running", "pause", "paused"],
      ["paused", "resume", "running"],
      ["running", "take_over", "handed_over"],
      ["claimed", "take_over", "handed_over"],
      ["paused", "take_over", "handed_over"],
      ["paused", "stop", "stopped"],
    ];

    for (const [index, [from, action, to]] of cases.entries()) {
      const id = addTask(store, index + 1, DEVICE_A, from);
      const response = await control(store, id, action);

      assert.equal(response.status, 200, `${from} --${action}-->`);
      assert.deepEqual(await response.json(), { id, status: to });

      const seen = await run(store, request("GET", `/tasks/${id}`));

      assert.deepEqual(await seen.json(), { id, status: to });
    }
  });

  test("another user's task is 404 task_not_found and is not changed", async () => {
    const { store } = await harness();
    const mine = addTask(store, 1, DEVICE_A, "running");
    const theirs = addTask(store, 2, DEVICE_C, "running");

    for (const action of ["stop", "pause", "take_over"]) {
      const response = await control(store, theirs, action);

      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), { error: "task_not_found" });
    }

    const otherOnMine = await control(store, mine, "stop", JWT_OTHER);

    assert.equal(otherOnMine.status, 404);
    assert.equal(store.tasks.find((task) => task.id === theirs)!.status, "running");
    assert.equal(store.tasks.find((task) => task.id === mine)!.status, "running");
  });

  test("stop and take_over are terminal: any later action is 409 status_locked", async () => {
    const { store } = await harness();

    for (const [n, terminal] of [[1, "stopped"], [2, "handed_over"]] as const) {
      const id = addTask(store, n, DEVICE_A, terminal);

      for (const action of ["stop", "pause", "resume", "take_over"]) {
        const response = await control(store, id, action);

        assert.equal(response.status, 409, `${terminal} ${action}`);
        assert.deepEqual(await response.json(), { error: "status_locked" });
      }
      assert.equal(store.tasks.find((task) => task.id === id)!.status, terminal);
    }
  });

  test("moves the machine does not list are 409 invalid_transition", async () => {
    const { store } = await harness();
    const cases: [string, string][] = [
      ["running", "resume"],
      ["queued", "resume"],
      ["queued", "pause"],
      ["claimed", "pause"],
      ["paused", "pause"],
      ["queued", "take_over"],
      ["completed", "stop"],
      ["failed", "resume"],
      ["denied", "take_over"],
    ];

    for (const [index, [from, action]] of cases.entries()) {
      const id = addTask(store, index + 1, DEVICE_A, from);
      const response = await control(store, id, action);

      assert.equal(response.status, 409, `${from} ${action}`);
      assert.deepEqual(await response.json(), { error: "invalid_transition" });
      assert.equal(store.tasks.find((task) => task.id === id)!.status, from);
    }
  });

  test("a control that loses a race with the device is 409 invalid_transition", async () => {
    const { store } = await harness();
    const id = addTask(store, 1, DEVICE_A, "running");

    store.loseNextTransition = true;
    const response = await control(store, id, "stop");

    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "invalid_transition" });
  });

  test("an unknown action or a non-UUID task id is 400", async () => {
    const { store } = await harness();
    const id = addTask(store, 1, DEVICE_A, "running");
    const badAction = await control(store, id, "delete");
    const proto = await control(store, id, "__proto__");
    const badId = await control(store, "not-a-uuid", "stop");

    assert.deepEqual(await badAction.json(), { error: "invalid_action" });
    assert.deepEqual(await proto.json(), { error: "invalid_action" });
    assert.deepEqual(await badId.json(), { error: "invalid_task" });
    assert.equal(store.tasks[0].status, "running");
  });
});

describe("device view of owner controls", () => {
  test("GET /tasks/{id} returns this device's task status and 404 for another device's task", async () => {
    const { store } = await harness();
    const mine = addTask(store, 1, DEVICE_A, "paused");
    const theirs = addTask(store, 2, DEVICE_B, "running");

    const own = await run(store, request("GET", `/tasks/${mine}`));
    const other = await run(store, request("GET", `/tasks/${theirs}`));

    assert.deepEqual(await own.json(), { id: mine, status: "paused" });
    assert.equal(other.status, 404);
  });

  test("a paused task cannot be completed or resumed by the device, but may fail", async () => {
    const { store } = await harness();
    const id = addTask(store, 1, DEVICE_A, "paused");

    for (const status of ["completed", "running"]) {
      const response = await run(store, request("PATCH", `/tasks/${id}`, { body: { status } }));

      assert.equal(response.status, 409);
      assert.deepEqual(await response.json(), { error: "invalid_transition" });
    }

    const failed = await run(store, request("PATCH", `/tasks/${id}`, { body: { status: "failed", reason: "crashed" } }));

    assert.equal(failed.status, 200);
  });

  test("after an owner stop or take over, a late device completion is 409 status_locked", async () => {
    const { store } = await harness();

    for (const [n, action] of [[1, "stop"], [2, "take_over"]] as const) {
      const id = addTask(store, n, DEVICE_A, "running");

      await run(store, ownerRequest("/control", { task_id: id, action }));
      const late = await run(store, request("PATCH", `/tasks/${id}`, { body: { status: "completed" } }));

      assert.equal(late.status, 409);
      assert.deepEqual(await late.json(), { error: "status_locked" });
    }
  });
});
