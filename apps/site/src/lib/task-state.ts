/**
 * Pure state machine for one task run. The transport feeds events in; the page
 * sends controls out only after the transport accepts them. Illegal transitions
 * are no-ops, so a late event after STOP cannot resurrect a stopped run.
 */

export type TaskMode = "standard" | "swarm";
export type TaskRunMode = "live" | "background";

export type TaskStatus =
  | "idle"
  | "queued"
  | "running"
  | "paused"
  | "taken_over"
  | "stopped"
  | "completed"
  | "failed";

export type TaskEvent =
  | { id: string; type: "log"; message: string }
  | { id: string; type: "file"; name: string; url: string }
  | { id: string; type: "result"; message: string }
  | { id: string; type: "error"; message: string }
  | { id: string; type: "complete" };

export interface ProducedFile {
  name: string;
  url: string;
}

export interface TaskState {
  status: TaskStatus;
  taskId: string | null;
  mode: TaskMode;
  runMode: TaskRunMode;
  events: TaskEvent[];
  result: string | null;
  error: string | null;
  files: ProducedFile[];
}

export const initialTaskState: TaskState = {
  status: "idle",
  taskId: null,
  mode: "standard",
  runMode: "live",
  events: [],
  result: null,
  error: null,
  files: [],
};

export type TaskAction =
  | { type: "submit"; taskId: string; mode: TaskMode; runMode: TaskRunMode }
  | { type: "event"; event: TaskEvent }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "takeOver" }
  | { type: "stop" }
  | { type: "fail"; message: string };

const ACTIVE: ReadonlySet<TaskStatus> = new Set(["queued", "running", "paused", "taken_over"]);
const TERMINAL: ReadonlySet<TaskStatus> = new Set(["idle", "stopped", "completed", "failed"]);

export function isActive(status: TaskStatus): boolean {
  return ACTIVE.has(status);
}

export function canSubmit(status: TaskStatus): boolean {
  return TERMINAL.has(status);
}

function appendEvent(state: TaskState, event: TaskEvent): TaskState {
  if (state.events.some((existing) => existing.id === event.id)) return state;
  const events = [...state.events, event];
  switch (event.type) {
    case "log":
      return { ...state, events, status: state.status === "queued" ? "running" : state.status };
    case "file":
      return { ...state, events, files: [...state.files, { name: event.name, url: event.url }] };
    case "result":
      return { ...state, events, result: event.message };
    case "error":
      return { ...state, events, status: "failed", error: event.message };
    case "complete":
      return { ...state, events, status: "completed" };
  }
}

export function taskReducer(state: TaskState, action: TaskAction): TaskState {
  switch (action.type) {
    case "submit":
      if (!canSubmit(state.status)) return state;
      return {
        ...initialTaskState,
        status: "queued",
        taskId: action.taskId,
        mode: action.mode,
        runMode: action.runMode,
      };
    case "event":
      if (!isActive(state.status)) return state;
      return appendEvent(state, action.event);
    case "pause":
      return state.status === "running" ? { ...state, status: "paused" } : state;
    case "resume":
      return state.status === "paused" || state.status === "taken_over"
        ? { ...state, status: "running" }
        : state;
    case "takeOver":
      return isActive(state.status) ? { ...state, status: "taken_over" } : state;
    case "stop":
      return isActive(state.status) ? { ...state, status: "stopped" } : state;
    case "fail":
      return isActive(state.status) ? { ...state, status: "failed", error: action.message } : state;
  }
}
