import type { TaskEvent, TaskMode, TaskRunMode } from "./task-state";

/**
 * The page depends only on this interface. The edge functions under
 * supabase/functions-pending/ do not provide a web transport yet: ocade-device-tasks
 * is authenticated by a paired device's token (see edge-api.ts for its client), and no
 * contract defines how a signed-in browser starts, controls or streams a task. Until
 * one does, the default transport below fails each call with the real reason.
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

export const TASK_BACKEND_MISSING =
  "Starting tasks from the website is not available yet. Tasks run on a paired computer, and no web task contract exists yet.";

/** Default transport until a task backend contract exists. Every call fails with a clear reason. */
export const unavailableTransport: TaskTransport = {
  start() {
    return Promise.reject(new Error(TASK_BACKEND_MISSING));
  },
  control() {
    return Promise.reject(new Error(TASK_BACKEND_MISSING));
  },
  subscribe() {
    return () => undefined;
  },
};
