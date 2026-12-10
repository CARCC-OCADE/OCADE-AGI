import { describe, expect, it } from "vitest";
import type { EdgeTarget } from "./edge";
import {
  createTaskTransport,
  FORBIDDEN_MESSAGE,
  NETWORK_MESSAGE,
  NOT_AVAILABLE_MESSAGE,
  NOT_SIGNED_IN_MESSAGE,
  SESSION_EXPIRED_MESSAGE,
  TaskTransportError,
  type TaskControl,
  type TaskTransport,
} from "./task-transport";

const BASE = "https://p.supabase.co/";
const TASK_ID = "11111111-2222-4333-8444-555555555555";
const TOKEN = "user-jwt";
const DEVICE_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

type Answer = { status: number; body?: unknown } | { reject: Error };

function fakeFetch(answer: (call: Recorded) => Answer) {
  const calls: Recorded[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Recorded = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: { ...(init?.headers as Record<string, string>) },
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const result = answer(call);
    if ("reject" in result) throw result.reject;
    return new Response(result.body === undefined ? null : JSON.stringify(result.body), {
      status: result.status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function transportWith(answer: (call: Recorded) => Answer, token: string | null = TOKEN) {
  const { fetchImpl, calls } = fakeFetch(answer);
  const target: EdgeTarget = { baseUrl: BASE, publishableKey: "sb_publishable_test", fetchImpl };
  const transport = createTaskTransport({ target, getAccessToken: async () => token });
  return { transport, calls };
}

const OK = { status: 200, body: { ok: true } };

async function failureOf(promise: Promise<unknown>): Promise<TaskTransportError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof TaskTransportError) return err;
    throw err;
  }
  throw new Error("expected the call to fail");
}

describe("start", () => {
  it("posts the device, capability, prompt and the user's JWT to the start route", async () => {
    const { transport, calls } = transportWith(() => ({ status: 201, body: { id: TASK_ID, status: "queued" } }));
    const started = await transport.start({ deviceId: DEVICE_ID, instruction: "summarise my inbox", mode: "swarm", runMode: "background" });

    expect(started).toEqual({ taskId: TASK_ID });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://p.supabase.co/functions/v1/ocade-device-tasks/start");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[0].headers.apikey).toBe("sb_publishable_test");
    expect(calls[0].body).toEqual({ device_id: DEVICE_ID, capability: "chat.run", prompt: "summarise my inbox" });
  });

  it("refuses an answer without a task id", async () => {
    const { transport } = transportWith(() => ({ status: 200, body: { task_id: "x" } }));
    const err = await failureOf(transport.start({ deviceId: DEVICE_ID, instruction: "hi", mode: "standard", runMode: "live" }));
    expect(err.message).toMatch(/unexpected answer/);
  });

  it("sends nothing when no one is signed in", async () => {
    const { transport, calls } = transportWith(() => OK, null);
    const err = await failureOf(transport.start({ deviceId: DEVICE_ID, instruction: "hi", mode: "standard", runMode: "live" }));
    expect(err.message).toBe(NOT_SIGNED_IN_MESSAGE);
    expect(calls).toHaveLength(0);
  });

  it("shows a session-expired message on 401", async () => {
    const { transport } = transportWith(() => ({ status: 401, body: { error: "unauthenticated" } }));
    const err = await failureOf(transport.start({ deviceId: DEVICE_ID, instruction: "hi", mode: "standard", runMode: "live" }));
    expect(err.message).toBe(SESSION_EXPIRED_MESSAGE);
  });

  it("reports a network failure in plain words", async () => {
    const { transport } = transportWith(() => ({ reject: new TypeError("Failed to fetch") }));
    const err = await failureOf(transport.start({ deviceId: DEVICE_ID, instruction: "hi", mode: "standard", runMode: "live" }));
    expect(err.message).toBe(NETWORK_MESSAGE);
  });
});

describe("control", () => {
  const cases: Array<[TaskControl, string]> = [
    ["stop", "stop"],
    ["pause", "pause"],
    ["resume", "resume"],
    ["takeOver", "take_over"],
  ];

  it.each(cases)("posts %s as the %s action with the task id and the user's JWT", async (control, action) => {
    const { transport, calls } = transportWith(() => OK);
    await transport.control(TASK_ID, control);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://p.supabase.co/functions/v1/ocade-device-tasks/control");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[0].body).toEqual({ task_id: TASK_ID, action });
  });

  it("sends nothing when no one is signed in", async () => {
    const { transport, calls } = transportWith(() => OK, null);
    const err = await failureOf(transport.control(TASK_ID, "stop"));
    expect(err.message).toBe(NOT_SIGNED_IN_MESSAGE);
    expect(calls).toHaveLength(0);
  });

  it("shows a session-expired message on 401", async () => {
    const { transport } = transportWith(() => ({ status: 401, body: { error: "unauthenticated" } }));
    const err = await failureOf(transport.control(TASK_ID, "pause"));
    expect(err.message).toBe(SESSION_EXPIRED_MESSAGE);
  });

  it("shows an owner-mismatch message on 403 and never the server text", async () => {
    const { transport } = transportWith(() => ({ status: 403, body: { error: "forbidden", detail: "owner user_9 != u" } }));
    const err = await failureOf(transport.control(TASK_ID, "takeOver"));
    expect(err.message).toBe(FORBIDDEN_MESSAGE);
    expect(err.message).not.toMatch(/user_9/);
  });

  it("explains an invalid transition with the server's code", async () => {
    const { transport } = transportWith(() => ({ status: 409, body: { error: "invalid_transition" } }));
    const err = await failureOf(transport.control(TASK_ID, "resume"));
    expect(err.message).toBe("That action does not apply to this task's current state.");
  });

  it("explains a locked task on status_locked", async () => {
    const { transport } = transportWith(() => ({ status: 409, body: { error: "status_locked" } }));
    const err = await failureOf(transport.control(TASK_ID, "stop"));
    expect(err.message).toMatch(/already been stopped or taken over/);
  });

  it("explains an unknown task on task_not_found", async () => {
    const { transport } = transportWith(() => ({ status: 404, body: { error: "task_not_found" } }));
    const err = await failureOf(transport.control(TASK_ID, "stop"));
    expect(err.message).toBe("That task no longer exists.");
  });

  it("falls back to a generic message for an unlisted server failure", async () => {
    const { transport } = transportWith(() => ({ status: 500, body: "internal stack trace" }));
    const err = await failureOf(transport.control(TASK_ID, "stop"));
    expect(err.message).toBe("The task service could not complete that. Try again.");
    expect(err.message).not.toMatch(/stack/);
  });

  it("rejects a malformed task id before any request", async () => {
    const { transport, calls } = transportWith(() => OK);
    const err = await failureOf(transport.control("not-a-uuid", "stop"));
    expect(err.message).toMatch(/not valid/);
    expect(calls).toHaveLength(0);
  });
});

describe("unavailable target", () => {
  it("refuses every call without a request when the page has no site target", async () => {
    const transport: TaskTransport = createTaskTransport({ target: null, getAccessToken: async () => TOKEN });
    const started = await failureOf(transport.start({ deviceId: DEVICE_ID, instruction: "hi", mode: "standard", runMode: "live" }));
    const controlled = await failureOf(transport.control(TASK_ID, "stop"));
    expect(started.message).toBe(NOT_AVAILABLE_MESSAGE);
    expect(controlled.message).toBe(NOT_AVAILABLE_MESSAGE);
  });
});
