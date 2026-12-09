import { assert, assertEquals, assertFalse } from "jsr:@std/assert@^1.0.0";

import {
  handleTasks,
  matchRoute,
  parseClaim,
  parseDevice,
  parseProgress,
  parseProgressBody,
  parseReport,
  parseTasks,
  type ClaimOutcome,
  type Device,
  type ProgressEvent,
  type ProgressOutcome,
  type ReportOutcome,
  type ReportUpdate,
  type TaskDependencies,
} from "./handler.ts";

const TOKEN = "A".repeat(43);
const DEVICE: Device = { deviceId: "9b1d2c3e-4f50-4a6b-8c7d-9e0f1a2b3c4d", userId: "1f2e3d4c-5b6a-4978-8a9b-0c1d2e3f4a5b" };
const TASK_ID = "bbbbbbbb-0000-4000-8000-000000000001";
const BASE = "https://example.test/functions/v1/ocade-device-tasks";

interface Calls {
  authenticate: string[];
  list: number;
  claim: string[];
  report: Array<{ taskId: string; update: ReportUpdate }>;
  progress: ProgressEvent[];
}

function fixture(overrides: Partial<{
  device: Device | null;
  claim: ClaimOutcome | Error;
  report: ReportOutcome | Error;
  list: unknown[] | Error;
  progress: ProgressOutcome | Error;
}> = {}) {
  const calls: Calls = { authenticate: [], list: 0, claim: [], report: [], progress: [] };
  const deps: TaskDependencies = {
    async authenticate(tokenHash) {
      calls.authenticate.push(tokenHash);

      return overrides.device === undefined ? DEVICE : overrides.device;
    },
    async list() {
      calls.list += 1;
      if (overrides.list instanceof Error) {throw overrides.list;}

      return (overrides.list ?? [{ id: TASK_ID, capability: "files", prompt: "read", created_at: "2026-12-09T00:00:00Z" }]) as never;
    },
    async claim(_device, taskId) {
      calls.claim.push(taskId);
      if (overrides.claim instanceof Error) {throw overrides.claim;}

      return overrides.claim ?? { claimed: true };
    },
    async report(_device, taskId, update) {
      calls.report.push({ taskId, update });
      if (overrides.report instanceof Error) {throw overrides.report;}

      return overrides.report ?? { outcome: "ok" };
    },
    async appendProgress(_device, event) {
      calls.progress.push(event);
      if (overrides.progress instanceof Error) {throw overrides.progress;}

      return overrides.progress ?? { outcome: "ok", seq: event.seq, duplicate: false };
    },
  };

  return { calls, deps };
}

function request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Request {
  const all: Record<string, string> = { Authorization: `Bearer ${TOKEN}`, ...headers };

  if (body !== undefined) {all["Content-Type"] ??= "application/json";}

  return new Request(`${BASE}${path}`, {
    method,
    headers: all,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

Deno.test("routes: list, claim and update, and anything else is 404", () => {
  assertEquals(matchRoute("/functions/v1/ocade-device-tasks/tasks"), { kind: "list" });
  assertEquals(matchRoute("/tasks/"), { kind: "list" });
  assertEquals(matchRoute(`/tasks/${TASK_ID}/claim`), { kind: "claim", taskId: TASK_ID });
  assertEquals(matchRoute(`/tasks/${TASK_ID}`), { kind: "update", taskId: TASK_ID });
  assertEquals(matchRoute("/tasks/not-a-uuid/claim"), null);
  assertEquals(matchRoute("/elsewhere"), null);
});

Deno.test("a wrong method on a known route is 405, and an unknown route is 404", async () => {
  const { calls, deps } = fixture();
  const wrongMethod = await handleTasks(request("POST", "/tasks"), deps);
  const unknown = await handleTasks(request("GET", "/nope"), deps);

  assertEquals(wrongMethod.status, 405);
  assertEquals(unknown.status, 404);
  assertEquals(calls.authenticate.length, 0);
});

Deno.test("a missing or malformed token is 401 and never reaches the database", async () => {
  const { calls, deps } = fixture();
  const none = await handleTasks(new Request(`${BASE}/tasks`), deps);
  const short = await handleTasks(request("GET", "/tasks", undefined, { Authorization: "Bearer short" }), deps);

  assertEquals(none.status, 401);
  assertEquals(short.status, 401);
  assertEquals(calls.authenticate.length, 0);
});

Deno.test("an unknown or revoked token is 401", async () => {
  const { deps } = fixture({ device: null });
  const response = await handleTasks(request("GET", "/tasks"), deps);

  assertEquals(response.status, 401);
  assertEquals(await response.json(), { error: "unauthenticated" });
});

Deno.test("only a SHA-256 of the token is looked up, and the token never appears in a response", async () => {
  const { calls, deps } = fixture();
  const response = await handleTasks(request("GET", "/tasks"), deps);
  const text = await response.text();

  assertEquals(response.status, 200);
  assertEquals(calls.authenticate.length, 1);
  assertFalse(calls.authenticate[0].includes(TOKEN));
  assertFalse(text.includes(TOKEN));
});

Deno.test("list returns only the wire fields for queued tasks", async () => {
  const { calls, deps } = fixture();
  const payload = await (await handleTasks(request("GET", "/tasks"), deps)).json();

  assertEquals(calls.list, 1);
  assertEquals(payload, {
    tasks: [{ id: TASK_ID, capability: "files", prompt: "read", created_at: "2026-12-09T00:00:00Z" }],
  });
});

Deno.test("claim: 200 when won, 409 when lost, and device_busy is named", async () => {
  const won = fixture({ claim: { claimed: true } });
  const wonResponse = await handleTasks(request("POST", `/tasks/${TASK_ID}/claim`), won.deps);

  assertEquals(wonResponse.status, 200);
  assertEquals(await wonResponse.json(), { claimed: true });
  assertEquals(won.calls.claim, [TASK_ID]);

  const lost = fixture({ claim: { claimed: false } });
  const lostResponse = await handleTasks(request("POST", `/tasks/${TASK_ID}/claim`), lost.deps);

  assertEquals(lostResponse.status, 409);
  assertEquals(await lostResponse.json(), { claimed: false });

  const busy = fixture({ claim: { claimed: false, error: "device_busy" } });
  const busyResponse = await handleTasks(request("POST", `/tasks/${TASK_ID}/claim`), busy.deps);

  assertEquals(busyResponse.status, 409);
  assertEquals(await busyResponse.json(), { claimed: false, error: "device_busy" });
});

Deno.test("update maps handed_over to the stored taken_over and answers with the wire name", async () => {
  const { calls, deps } = fixture();
  const response = await handleTasks(request("PATCH", `/tasks/${TASK_ID}`, { status: "handed_over", reason: "to web" }), deps);

  assertEquals(response.status, 200);
  assertEquals(await response.json(), { status: "handed_over" });
  assertEquals(calls.report[0].update.status, "taken_over");
  assertEquals(calls.report[0].update.reason, "to web");
});

Deno.test("update passes result and reason through, and omits what was not sent", async () => {
  const { calls, deps } = fixture();

  await handleTasks(request("PATCH", `/tasks/${TASK_ID}`, { status: "completed", result: "answer" }), deps);
  assertEquals(calls.report[0].update, { status: "completed", result: "answer" });
});

Deno.test("update refuses unknown statuses, including the claim-only ones, with 400", async () => {
  for (const status of ["claimed", "queued", "waiting", "blocked", "nonsense"]) {
    const { calls, deps } = fixture();
    const response = await handleTasks(request("PATCH", `/tasks/${TASK_ID}`, { status }), deps);

    assertEquals(response.status, 400, status);
    assertEquals(await response.json(), { error: "invalid_status" });
    assertEquals(calls.report.length, 0);
  }
});

Deno.test("update refuses bad bodies with 400 or 415 before any database call", async () => {
  const bad: Array<[unknown, Record<string, string>?]> = [
    ["not json"],
    [{ status: "running", extra: true }],
    [{ status: "running", reason: "x".repeat(501) }],
    [{ status: "completed", result: "x".repeat(8001) }],
    [{ status: 1 }],
    [{ reason: "no status" }],
    [{ status: "running" }, { "Content-Type": "text/plain" }],
  ];

  for (const [body, headers] of bad) {
    const { calls, deps } = fixture();
    const response = await handleTasks(request("PATCH", `/tasks/${TASK_ID}`, body, headers), deps);

    assert(response.status === 400 || response.status === 415, JSON.stringify(body));
    assertEquals(calls.report.length, 0);
  }
});

Deno.test("update refuses bodies over 16 KiB with 413 before any database call", async () => {
  const { calls, deps } = fixture();
  const response = await handleTasks(request("PATCH", `/tasks/${TASK_ID}`, { status: "completed", result: "x".repeat(17000) }), deps);

  assertEquals(response.status, 413);
  assertEquals(calls.report.length, 0);
});

Deno.test("update classifies cancellation, handover and terminal refusals", async () => {
  const locked = fixture({ report: { outcome: "status_locked" } });
  const lockedResponse = await handleTasks(request("PATCH", `/tasks/${TASK_ID}`, { status: "running" }), locked.deps);

  assertEquals(lockedResponse.status, 409);
  assertEquals(await lockedResponse.json(), { error: "status_locked" });

  const terminal = fixture({ report: { outcome: "invalid_transition" } });
  const terminalResponse = await handleTasks(request("PATCH", `/tasks/${TASK_ID}`, { status: "running" }), terminal.deps);

  assertEquals(terminalResponse.status, 409);
  assertEquals(await terminalResponse.json(), { error: "invalid_transition" });

  const missing = fixture({ report: { outcome: "not_found" } });
  const missingResponse = await handleTasks(request("PATCH", `/tasks/${TASK_ID}`, { status: "running" }), missing.deps);

  assertEquals(missingResponse.status, 404);
  assertEquals(await missingResponse.json(), { error: "not_found" });
});

Deno.test("database failures are 503 with no detail", async () => {
  const failing = fixture({
    list: new Error("select jarvis_tasks exploded"),
    claim: new Error("x"),
    report: new Error("y"),
    progress: new Error("z"),
  });

  for (const [method, path, body] of [
    ["GET", "/tasks", undefined],
    ["POST", `/tasks/${TASK_ID}/claim`, undefined],
    ["PATCH", `/tasks/${TASK_ID}`, { status: "running" }],
    ["POST", "/progress", { task_id: TASK_ID, seq: 1, kind: "tool", text: "using web_search" }],
  ] as const) {
    const response = await handleTasks(request(method, path, body), failing.deps);

    assertEquals(response.status, 503);
    assertEquals(await response.text(), '{"error":"service_unavailable"}');
  }
});

function progressBody(overrides: Record<string, unknown> = {}) {
  return { task_id: TASK_ID, seq: 1, kind: "tool", text: "using web_search", ...overrides };
}

Deno.test("routes: progress is its own POST route", () => {
  assertEquals(matchRoute("/functions/v1/ocade-device-tasks/progress"), { kind: "progress" });
  assertEquals(matchRoute("/progress/"), { kind: "progress" });
});

Deno.test("progress: a wrong method is 405 and never reaches the database", async () => {
  const { calls, deps } = fixture();
  const response = await handleTasks(request("GET", "/progress"), deps);

  assertEquals(response.status, 405);
  assertEquals(calls.progress.length, 0);
});

Deno.test("progress: an accepted event reaches the database with its own fields and answers seq and duplicate", async () => {
  const { calls, deps } = fixture();
  const response = await handleTasks(request("POST", "/progress", progressBody({ kind: "message", text: "Found 2 sources." })), deps);

  assertEquals(response.status, 200);
  assertEquals(await response.json(), { seq: 1, duplicate: false });
  assertEquals(calls.progress, [{ taskId: TASK_ID, seq: 1, kind: "message", text: "Found 2 sources." }]);
});

Deno.test("progress: a repeated seq is acknowledged as a duplicate, not an error", async () => {
  const { deps } = fixture({ progress: { outcome: "ok", seq: 4, duplicate: true } });
  const response = await handleTasks(request("POST", "/progress", progressBody({ seq: 4 })), deps);

  assertEquals(response.status, 200);
  assertEquals(await response.json(), { seq: 4, duplicate: true });
});

Deno.test("progress: tool, message and status are the only kinds", async () => {
  for (const kind of ["tool", "message", "status"]) {
    const { deps } = fixture();

    assertEquals((await handleTasks(request("POST", "/progress", progressBody({ kind })), deps)).status, 200, kind);
  }
  for (const kind of ["running", "claimed", "Tool", ""]) {
    const { calls, deps } = fixture();
    const response = await handleTasks(request("POST", "/progress", progressBody({ kind })), deps);

    assertEquals(response.status, 400, kind);
    assertEquals(await response.json(), { error: "invalid_kind" }, kind);
    assertEquals(calls.progress.length, 0);
  }
});

Deno.test("progress: malformed bodies are refused before any database call", async () => {
  const bad: Array<[unknown, Record<string, string>?]> = [
    ["not json"],
    [[progressBody()]],
    [progressBody({ extra: true })],
    [progressBody({ task_id: "not-a-uuid" })],
    [progressBody({ task_id: undefined })],
    [progressBody({ seq: 0 })],
    [progressBody({ seq: 1.5 })],
    [progressBody({ seq: "1" })],
    [progressBody({ seq: 2147483648 })],
    [progressBody({ text: "" })],
    [progressBody({ text: 7 })],
    [progressBody({ text: "x".repeat(2001) })],
    [progressBody(), { "Content-Type": "text/plain" }],
  ];

  for (const [body, headers] of bad) {
    const { calls, deps } = fixture();
    const response = await handleTasks(request("POST", "/progress", body, headers), deps);

    assert(response.status === 400 || response.status === 415, JSON.stringify(body));
    assertEquals(calls.progress.length, 0, JSON.stringify(body));
  }
});

Deno.test("progress: text is bounded by characters, so 2000 astral characters pass and 2001 do not", async () => {
  const accepted = fixture();
  const ok = await handleTasks(request("POST", "/progress", progressBody({ text: "😀".repeat(2000) })), accepted.deps);

  assertEquals(ok.status, 200);

  const refused = fixture();
  const over = await handleTasks(request("POST", "/progress", progressBody({ text: "😀".repeat(2001) })), refused.deps);

  assertEquals(over.status, 400);
  assertEquals(refused.calls.progress.length, 0);
});

Deno.test("progress: a body over 16 KiB is 413 before it is parsed", async () => {
  const { calls, deps } = fixture();
  const response = await handleTasks(request("POST", "/progress", progressBody({ padding: "x".repeat(17000) })), deps);

  assertEquals(response.status, 413);
  assertEquals(calls.progress.length, 0);
});

Deno.test("progress: database refusals map to their statuses", async () => {
  const cases: Array<[ProgressOutcome, number, string]> = [
    [{ outcome: "not_found" }, 404, "not_found"],
    [{ outcome: "status_locked" }, 409, "status_locked"],
    [{ outcome: "invalid_transition" }, 409, "invalid_transition"],
    [{ outcome: "seq_conflict" }, 409, "seq_conflict"],
    [{ outcome: "seq_out_of_order" }, 409, "seq_out_of_order"],
  ];

  for (const [outcome, status, error] of cases) {
    const { deps } = fixture({ progress: outcome });
    const response = await handleTasks(request("POST", "/progress", progressBody()), deps);

    assertEquals(response.status, status, error);
    assertEquals(await response.json(), { error }, error);
  }
});

Deno.test("progress: parseProgressBody keeps the four fields and refuses the rest", () => {
  assertEquals(parseProgressBody(progressBody({ text: "hi" })), {
    ok: true,
    event: { taskId: TASK_ID, seq: 1, kind: "tool", text: "hi" },
  });
  assertEquals(parseProgressBody(progressBody({ kind: "nope" })), { ok: false, error: "invalid_kind" });
  assertEquals(parseProgressBody(progressBody({ extra: 1 })), { ok: false, error: "invalid_request" });
});

Deno.test("progress: malformed database answers are errors, not guesses", () => {
  assertEquals(parseProgress({ outcome: "ok", seq: 3, duplicate: true }), { outcome: "ok", seq: 3, duplicate: true });
  assertEquals(parseProgress({ outcome: "seq_conflict" }), { outcome: "seq_conflict" });

  for (const bad of [null, {}, { outcome: "ok", seq: "3", duplicate: false }, { outcome: "ok", seq: 3 }, { outcome: "maybe" }]) {
    let threw = false;

    try { parseProgress(bad); } catch { threw = true; }
    assert(threw, JSON.stringify(bad));
  }
});

Deno.test("malformed database answers are errors, not guesses", () => {
  assertEquals(parseDevice(null), null);
  assertEquals(parseDevice({ device_id: DEVICE.deviceId, user_id: DEVICE.userId }), DEVICE);
  assertEquals(parseClaim({ claimed: true }), { claimed: true });
  assertEquals(parseClaim({ claimed: false, error: "device_busy" }), { claimed: false, error: "device_busy" });
  assertEquals(parseReport({ outcome: "ok" }), { outcome: "ok" });
  assertEquals(parseTasks([]), []);

  const bad: Array<() => unknown> = [
    () => parseDevice({ device_id: "x", user_id: DEVICE.userId }),
    () => parseClaim(null),
    () => parseClaim({ claimed: "yes" }),
    () => parseReport({ outcome: "maybe" }),
    () => parseTasks({ tasks: [] }),
    () => parseTasks([{ id: TASK_ID, capability: "files" }]),
  ];

  for (const attempt of bad) {
    let threw = false;

    try { attempt(); } catch { threw = true; }
    assert(threw);
  }
});
