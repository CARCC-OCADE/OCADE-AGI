import type { ProgressKind, TaskStatus } from "./task-state";

/**
 * Pure helpers for reading progress from public.jarvis_task_events and public.jarvis_tasks.
 * Rows come from the database as untyped JSON, so they are parsed here at the boundary and
 * anything malformed is dropped rather than rendered.
 */

export const PROGRESS_POLL_INTERVAL_MS = 3000;
/** Rows requested per poll. A longer backlog is drained over successive polls. */
export const PROGRESS_PAGE_SIZE = 200;

const KINDS: readonly string[] = ["tool", "message", "status"];
const MAX_TEXT_LENGTH = 2000;

export interface ProgressRow {
  seq: number;
  kind: ProgressKind;
  text: string;
}

export function parseProgressRow(raw: unknown): ProgressRow | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { seq, kind, text } = raw as Record<string, unknown>;
  if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 1) return null;
  if (typeof kind !== "string" || !KINDS.includes(kind)) return null;
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_TEXT_LENGTH) return null;
  return { seq, kind: kind as ProgressKind, text };
}

/** Maps a jarvis_tasks.status value to the page's status. Unknown values map to null and are ignored. */
export function statusFromDb(status: unknown): TaskStatus | null {
  switch (status) {
    case "queued":
    case "claimed":
      return "queued";
    case "running":
      return "running";
    case "waiting":
      return "paused";
    case "taken_over":
      return "taken_over";
    case "stopped":
      return "stopped";
    case "completed":
      return "completed";
    case "failed":
    case "denied":
      return "failed";
    default:
      return null;
  }
}

/** Once a task reaches one of these, nothing more will be appended, so polling stops. */
export function isFinalDbStatus(status: unknown): boolean {
  return status === "completed" || status === "failed" || status === "denied" || status === "stopped";
}
