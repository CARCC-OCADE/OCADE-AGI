import type { SupabaseClient } from "@supabase/supabase-js";
import {
  FUNCTION_DEVICE_TASKS,
  type TaskControlRequest,
  type TaskStartRequest,
  type TaskStartResponse,
} from "./contracts";
import { describeFunctionFailure } from "./function-errors";
import { supabase } from "./supabase";
import type { TaskEvent, TaskMode, TaskRunMode } from "./task-state";

/**
 * The page depends only on this interface. The default implementation calls the
 * ocade-device-tasks edge function through the Supabase client. Until that
 * function is deployed, every call fails with a "not connected yet" message that
 * the page shows verbatim.
 */

export type TaskControl = "stop" | "pause" | "resume" | "takeOver";

export interface StartTaskInput {
  instruction: string;
  mode: TaskMode;
  runMode: TaskRunMode;
}

export interface TaskTransport {
  start(input: StartTaskInput): Promise<{ taskId: string }>;
  control(taskId: string, control: TaskControl): Promise<void>;
  /** Returns an unsubscribe function. */
  subscribe(taskId: string, onEvent: (event: TaskEvent) => void): () => void;
}

export const TASK_NOT_CONFIGURED =
  "Tasks are unavailable because the site is missing its public Supabase settings. Nothing was started.";

export function createSupabaseTaskTransport(client: SupabaseClient | null): TaskTransport {
  function requireClient(): SupabaseClient {
    if (!client) throw new Error(TASK_NOT_CONFIGURED);
    return client;
  }

  return {
    async start(input) {
      const body: TaskStartRequest = {
        action: "start",
        instruction: input.instruction,
        mode: input.mode,
        runMode: input.runMode,
      };
      const { data, error } = await requireClient().functions.invoke<TaskStartResponse>(FUNCTION_DEVICE_TASKS, {
        method: "POST",
        body,
      });
      if (error) throw new Error(describeFunctionFailure("Starting a task", FUNCTION_DEVICE_TASKS, error));
      if (typeof data?.taskId !== "string" || data.taskId === "") {
        throw new Error("The task service did not return a task id. Nothing was started.");
      }
      return { taskId: data.taskId };
    },

    async control(taskId, control) {
      const body: TaskControlRequest = { action: "control", taskId, control };
      const { error } = await requireClient().functions.invoke(FUNCTION_DEVICE_TASKS, { method: "POST", body });
      if (error) throw new Error(describeFunctionFailure("Changing the task", FUNCTION_DEVICE_TASKS, error));
    },

    // No event stream is defined for the browser yet (no realtime channel or polling endpoint
    // exists in supabase/functions-pending). start() cannot succeed until the function is deployed,
    // so the page never reaches a subscription in the meantime.
    subscribe() {
      return () => undefined;
    },
  };
}

/** Shared transport bound to the browser Supabase client (null when the build has no public config). */
export const taskTransport: TaskTransport = createSupabaseTaskTransport(supabase);
