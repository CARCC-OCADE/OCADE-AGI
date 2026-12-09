import type { TaskEvent, TaskMode, TaskRunMode } from "./task-state";

/**
 * The task backend is not defined in this repository. The page depends only on
 * this interface, so a real transport can replace the placeholder below without
 * touching the UI or the reducer.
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
  "The task backend is not deployed yet. No task edge function is defined in this repository.";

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
