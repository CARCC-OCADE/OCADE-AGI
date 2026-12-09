import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FUNCTION_DEVICE_TASKS } from "./contracts";
import { PROGRESS_POLL_INTERVAL_MS } from "./task-progress";
import {
  createSupabaseTaskTransport,
  TASK_NOT_CONFIGURED,
  TASK_PROGRESS_NOT_CONNECTED,
} from "./task-transport";

function fakeClient(invoke: ReturnType<typeof vi.fn>): SupabaseClient {
  return { functions: { invoke } } as unknown as SupabaseClient;
}

const START = { instruction: "Summarise my inbox", mode: "standard" as const, runMode: "live" as const };

describe("createSupabaseTaskTransport", () => {
  it("rejects every call with a clear message when the site has no Supabase config", async () => {
    const transport = createSupabaseTaskTransport(null);
    await expect(transport.start(START)).rejects.toThrow(TASK_NOT_CONFIGURED);
    await expect(transport.control("task-1", "stop")).rejects.toThrow(TASK_NOT_CONFIGURED);
  });

  it("starts a task by POSTing to ocade-device-tasks and returns the task id", async () => {
    const invoke = vi.fn().mockResolvedValue({ data: { taskId: "task-1" }, error: null });
    const transport = createSupabaseTaskTransport(fakeClient(invoke));

    await expect(transport.start(START)).resolves.toEqual({ taskId: "task-1" });
    expect(invoke).toHaveBeenCalledWith(FUNCTION_DEVICE_TASKS, {
      method: "POST",
      body: { action: "start", instruction: START.instruction, mode: "standard", runMode: "live" },
    });
  });

  it("reports a not-deployed function as not connected yet", async () => {
    const invoke = vi.fn().mockResolvedValue({ data: null, error: new FunctionsHttpError(new Response(null, { status: 404 })) });
    const transport = createSupabaseTaskTransport(fakeClient(invoke));

    await expect(transport.start(START)).rejects.toThrow(
      "Starting a task is not connected yet. The ocade-device-tasks service is not deployed, so nothing was changed.",
    );
  });

  it("reports an unreachable function as not connected yet", async () => {
    const invoke = vi.fn().mockResolvedValue({ data: null, error: new FunctionsFetchError({}) });
    const transport = createSupabaseTaskTransport(fakeClient(invoke));

    await expect(transport.start(START)).rejects.toThrow(/^Starting a task is not connected yet\./);
  });

  it("refuses a start response without a task id instead of inventing one", async () => {
    const invoke = vi.fn().mockResolvedValue({ data: { ok: true }, error: null });
    const transport = createSupabaseTaskTransport(fakeClient(invoke));

    await expect(transport.start(START)).rejects.toThrow("The task service did not return a task id. Nothing was started.");
  });

  it("sends control requests with the task id and control kind", async () => {
    const invoke = vi.fn().mockResolvedValue({ data: null, error: null });
    const transport = createSupabaseTaskTransport(fakeClient(invoke));

    await expect(transport.control("task-1", "takeOver")).resolves.toBeUndefined();
    expect(invoke).toHaveBeenCalledWith(FUNCTION_DEVICE_TASKS, {
      method: "POST",
      body: { action: "control", taskId: "task-1", control: "takeOver" },
    });
  });

  it("reports progress as not configured, and subscribes to nothing, when the site has no Supabase config", () => {
    const transport = createSupabaseTaskTransport(null);
    const listener = { onEvent: vi.fn(), onStatus: vi.fn(), onLink: vi.fn() };
    const unsubscribe = transport.subscribe("task-1", listener);
    expect(listener.onLink).toHaveBeenCalledWith({ state: "notConnected", message: TASK_NOT_CONFIGURED });
    expect(listener.onEvent).not.toHaveBeenCalled();
    expect(unsubscribe()).toBeUndefined();
  });
});

interface ReadOptions {
  events?: unknown[];
  eventsError?: { code: string; message: string } | null;
  eventsStatus?: number;
  taskStatus?: string | null;
}

/** A client whose reads answer from `options`, plus a realtime channel that records its wiring. */
function readClient(options: ReadOptions) {
  const eventsQuery = { select: vi.fn(), eq: vi.fn(), gt: vi.fn(), order: vi.fn(), limit: vi.fn() };
  for (const step of [eventsQuery.select, eventsQuery.eq, eventsQuery.gt, eventsQuery.order]) {
    step.mockReturnValue(eventsQuery);
  }
  eventsQuery.limit.mockImplementation(async () => ({
    data: options.eventsError ? null : (options.events ?? []),
    error: options.eventsError ?? null,
    status: options.eventsError ? (options.eventsStatus ?? 404) : 200,
  }));

  const statusQuery = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() };
  statusQuery.select.mockReturnValue(statusQuery);
  statusQuery.eq.mockReturnValue(statusQuery);
  statusQuery.maybeSingle.mockImplementation(async () => ({
    data: options.taskStatus === null || options.taskStatus === undefined ? null : { status: options.taskStatus },
    error: null,
  }));

  const channel = { on: vi.fn(), subscribe: vi.fn() };
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);

  const client = {
    from: vi.fn((table: string) => (table === "jarvis_task_events" ? eventsQuery : statusQuery)),
    channel: vi.fn(() => channel),
    removeChannel: vi.fn(),
  };
  return { client: client as unknown as SupabaseClient, raw: client, eventsQuery, channel };
}

function listenerSpies() {
  return { onEvent: vi.fn(), onStatus: vi.fn(), onLink: vi.fn() };
}

describe("subscribe (progress reads)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("delivers rows in seq order, drops malformed ones, and reports the link live", async () => {
    const { client } = readClient({
      events: [
        { seq: 1, kind: "tool", text: "First" },
        { seq: 2, kind: "message", text: "Second" },
        { seq: 3, kind: "shell", text: "Unknown kind" },
        { seq: 4, kind: "status", text: "" },
      ],
      taskStatus: "running",
    });
    const listener = listenerSpies();
    const unsubscribe = createSupabaseTaskTransport(client).subscribe("task-1", listener);

    await vi.waitFor(() => expect(listener.onLink).toHaveBeenCalledWith({ state: "live" }));
    expect(listener.onEvent.mock.calls.map(([event]) => event.seq)).toEqual([1, 2]);
    expect(listener.onEvent.mock.calls[1][0]).toMatchObject({ type: "progress", kind: "message", text: "Second" });
    expect(listener.onStatus).toHaveBeenCalledWith("running");
    unsubscribe();
  });

  it("asks only for rows after the last seq it delivered", async () => {
    vi.useFakeTimers();
    const { client, eventsQuery } = readClient({
      events: [{ seq: 1, kind: "tool", text: "One" }],
      taskStatus: "running",
    });
    const unsubscribe = createSupabaseTaskTransport(client).subscribe("task-1", listenerSpies());

    await vi.advanceTimersByTimeAsync(0);
    expect(eventsQuery.gt).toHaveBeenLastCalledWith("seq", 0);
    await vi.advanceTimersByTimeAsync(PROGRESS_POLL_INTERVAL_MS);
    expect(eventsQuery.gt).toHaveBeenLastCalledWith("seq", 1);
    unsubscribe();
  });

  it("polls every 3 seconds while the task runs, and stops once it reaches a final status", async () => {
    vi.useFakeTimers();
    const { client, raw, channel } = readClient({ taskStatus: "running" });
    const unsubscribe = createSupabaseTaskTransport(client).subscribe("task-1", listenerSpies());

    await vi.advanceTimersByTimeAsync(0);
    const afterFirst = raw.from.mock.calls.length;
    await vi.advanceTimersByTimeAsync(PROGRESS_POLL_INTERVAL_MS);
    expect(raw.from.mock.calls.length).toBeGreaterThan(afterFirst);
    expect(channel.subscribe).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(raw.removeChannel).toHaveBeenCalledWith(channel);
  });

  it("stops polling and removes the channel once the task is completed", async () => {
    vi.useFakeTimers();
    const { client, raw, channel } = readClient({ taskStatus: "completed" });
    const listener = listenerSpies();
    createSupabaseTaskTransport(client).subscribe("task-1", listener);

    await vi.advanceTimersByTimeAsync(0);
    expect(listener.onStatus).toHaveBeenCalledWith("completed");
    expect(raw.removeChannel).toHaveBeenCalledWith(channel);
    const calls = raw.from.mock.calls.length;
    await vi.advanceTimersByTimeAsync(PROGRESS_POLL_INTERVAL_MS * 3);
    expect(raw.from.mock.calls.length).toBe(calls);
  });

  it("says progress is not connected yet when the events table is missing", async () => {
    const { client } = readClient({ eventsError: { code: "PGRST205", message: "not in schema cache" } });
    const listener = listenerSpies();
    const unsubscribe = createSupabaseTaskTransport(client).subscribe("task-1", listener);

    await vi.waitFor(() =>
      expect(listener.onLink).toHaveBeenCalledWith({ state: "notConnected", message: TASK_PROGRESS_NOT_CONNECTED }),
    );
    expect(listener.onEvent).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("reports other read failures as an error that will retry, not as not connected", async () => {
    const { client } = readClient({ eventsError: { code: "XX000", message: "boom" }, eventsStatus: 500 });
    const listener = listenerSpies();
    const unsubscribe = createSupabaseTaskTransport(client).subscribe("task-1", listener);

    await vi.waitFor(() =>
      expect(listener.onLink).toHaveBeenCalledWith({
        state: "error",
        message: "Task progress could not be loaded. It will retry.",
      }),
    );
    unsubscribe();
  });
});
