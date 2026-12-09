/**
 * The device-side task status machine, as the companion's SupabaseTaskQueue expects it
 * (apps/companion/companion/queue.py). Pure: no I/O, so the Node tests exercise the same rules.
 */

export const QUEUED = "queued";
export const CLAIMED = "claimed";
export const RUNNING = "running";
export const COMPLETED = "completed";
export const FAILED = "failed";
export const DENIED = "denied";
export const STOPPED = "stopped";
export const HANDED_OVER = "handed_over";

/** Statuses a device may report with PATCH. `claimed` is reached only through the claim call. */
export const REPORTABLE = [RUNNING, COMPLETED, FAILED, DENIED, STOPPED, HANDED_OVER] as const;

/** Once a task is stopped or handed over, no device update is accepted (409 status_locked). */
const STICKY: ReadonlySet<string> = new Set([STOPPED, HANDED_OVER]);

/** Legal moves. Anything not listed (including every move out of a terminal status) is invalid. */
const TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  [QUEUED]: [CLAIMED, DENIED],
  [CLAIMED]: [RUNNING, FAILED, STOPPED, HANDED_OVER],
  [RUNNING]: [COMPLETED, FAILED, STOPPED, HANDED_OVER],
};

export type ReportVerdict =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: "status_locked" | "invalid_transition" };

export function isReportable(status: unknown): status is (typeof REPORTABLE)[number] {
  return typeof status === "string" && (REPORTABLE as readonly string[]).includes(status);
}

export function reportVerdict(current: string, next: string): ReportVerdict {
  if (STICKY.has(current)) {return { ok: false, error: "status_locked" };}
  if (!(TRANSITIONS[current] ?? []).includes(next)) {return { ok: false, error: "invalid_transition" };}

  return { ok: true };
}

/**
 * Kill-switch rows that stop this device. A device stops when the global execution switch or its
 * own kind's switch is paused. Android is not a companion kind, so it has no kind switch.
 */
export const CONTROL_KEYS: Readonly<Record<string, readonly string[]>> = {
  agent: ["jarvis_execution", "jarvis_agent"],
  extension: ["jarvis_execution", "jarvis_extension"],
  android: ["jarvis_execution"],
};

export function controlKeysFor(kind: string): readonly string[] {
  return CONTROL_KEYS[kind] ?? ["jarvis_execution"];
}
