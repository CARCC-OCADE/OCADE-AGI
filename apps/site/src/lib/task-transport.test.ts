import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { FUNCTION_DEVICE_TASKS } from "./contracts";
import { createSupabaseTaskTransport, TASK_NOT_CONFIGURED } from "./task-transport";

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

  it("returns a no-op unsubscribe, since no browser event stream is defined yet", () => {
    const transport = createSupabaseTaskTransport(null);
    const unsubscribe = transport.subscribe("task-1", () => undefined);
    expect(unsubscribe()).toBeUndefined();
  });
});
