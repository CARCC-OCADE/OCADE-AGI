/**
 * The task status machine: the device side, as the companion's SupabaseTaskQueue expects it
 * (apps/companion/companion/queue.py), and the owner side the website drives (stop, pause, resume,
 * take over). Pure: no I/O, so the Node tests exercise the same rules.
 */

export const QUEUED = "queued";
export const CLAIMED = "claimed";
export const RUNNING = "running";
export const COMPLETED = "completed";
export const FAILED = "failed";
export const DENIED = "denied";
export const STOPPED = "stopped";
export const HANDED_OVER = "handed_over";
/** Set only by the owner. The device sees it through GET /tasks/{id} and waits for resume. */
export const PAUSED = "paused";

/** Statuses a device may report with PATCH. `claimed` is reached only through the claim call. */
export const REPORTABLE = [RUNNING, COMPLETED, FAILED, DENIED, STOPPED, HANDED_OVER] as const;

/** Once a task is stopped or handed over, no device update is accepted (409 status_locked). */
const STICKY: ReadonlySet<string> = new Set([STOPPED, HANDED_OVER]);

/** Legal moves. Anything not listed (including every move out of a terminal status) is invalid. */
const TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  [QUEUED]: [CLAIMED, DENIED],
  [CLAIMED]: [RUNNING, FAILED, STOPPED, HANDED_OVER],
  [RUNNING]: [COMPLETED, FAILED, STOPPED, HANDED_OVER],
  // A paused device may still give up the task, but it does not run on or complete until resumed.
  [PAUSED]: [FAILED, STOPPED, HANDED_OVER],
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

/** Owner actions from the website, mapped to the statuses each may leave and the status it writes. */
export const OWNER_ACTIONS = {
  stop: { from: [QUEUED, CLAIMED, RUNNING, PAUSED], to: STOPPED },
  pause: { from: [RUNNING], to: PAUSED },
  resume: { from: [PAUSED], to: RUNNING },
  take_over: { from: [CLAIMED, RUNNING, PAUSED], to: HANDED_OVER },
} as const satisfies Readonly<Record<string, { readonly from: readonly string[]; readonly to: string }>>;

export type OwnerAction = keyof typeof OWNER_ACTIONS;

export function isOwnerAction(action: unknown): action is OwnerAction {
  return typeof action === "string" && Object.hasOwn(OWNER_ACTIONS, action);
}

/** Same verdict shape as the device side: sticky statuses are locked, anything else unlisted is invalid. */
export function ownerVerdict(current: string, action: OwnerAction): ReportVerdict {
  if (STICKY.has(current)) {return { ok: false, error: "status_locked" };}
  if (!(OWNER_ACTIONS[action].from as readonly string[]).includes(current)) {
    return { ok: false, error: "invalid_transition" };
  }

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
