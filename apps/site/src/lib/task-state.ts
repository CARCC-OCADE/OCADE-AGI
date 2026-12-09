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

export type ProgressKind = "tool" | "message" | "status";

export type TaskEvent =
  | { id: string; type: "log"; message: string }
  | { id: string; type: "progress"; seq: number; kind: ProgressKind; text: string }
  | { id: string; type: "file"; name: string; url: string }
  | { id: string; type: "result"; message: string }
  | { id: string; type: "error"; message: string }
  | { id: string; type: "complete" };

/** Most events kept for rendering. Older ones are dropped so a long task cannot grow the page without bound. */
export const MAX_EVENTS = 200;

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
  | { type: "sync"; status: TaskStatus }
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

/**
 * Progress rows are kept in seq order. A row whose seq is already held is a duplicate (the poll
 * and the realtime channel can both deliver it) and is dropped by the caller.
 */
function mergeEvent(events: TaskEvent[], event: TaskEvent): TaskEvent[] {
  if (event.type !== "progress") return [...events, event];
  const at = events.findIndex((existing) => existing.type === "progress" && existing.seq > event.seq);
  if (at === -1) return [...events, event];
  return [...events.slice(0, at), event, ...events.slice(at)];
}

function appendEvent(state: TaskState, event: TaskEvent): TaskState {
  if (state.events.some((existing) => existing.id === event.id)) return state;
  if (event.type === "progress" && state.events.some((e) => e.type === "progress" && e.seq === event.seq)) {
    return state;
  }
  const events = mergeEvent(state.events, event).slice(-MAX_EVENTS);
  switch (event.type) {
    case "log":
    case "progress":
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
    case "sync":
      // The database row is the source of truth for the status of a task that has a row.
      return state.taskId && state.status !== action.status ? { ...state, status: action.status } : state;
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
