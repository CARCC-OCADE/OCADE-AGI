/**
 * ocade-device-tasks: a paired companion lists, claims and reports on tasks the web app queued for it.
 *
 * Contract: supabase/contracts/ocade-device-tasks.md. Pure logic only: the database calls are
 * injected. The status machine itself lives in the RPCs (migration 20261211000100), so this file
 * only maps wire names, checks the request, and classifies answers.
 *
 * Nothing in this file logs. The device token is hashed before it is looked up, and it never appears
 * in a response.
 */

export const REPORTABLE = ["running", "completed", "failed", "denied", "stopped", "handed_over"] as const;
export type WireStatus = (typeof REPORTABLE)[number];

/** Wire status to stored status. handed_over is stored as the existing taken_over. */
const STORED: Readonly<Record<WireStatus, string>> = {
  running: "running",
  completed: "completed",
  failed: "failed",
  denied: "denied",
  stopped: "stopped",
  handed_over: "taken_over",
};

export const PROGRESS_KINDS = ["tool", "message", "status"] as const;
export type ProgressKind = (typeof PROGRESS_KINDS)[number];

export interface ProgressEvent {
  readonly taskId: string;
  readonly seq: number;
  readonly kind: ProgressKind;
  readonly text: string;
}

export interface Device {
  readonly deviceId: string;
  readonly userId: string;
}

export interface TaskRow {
  readonly id: string;
  readonly capability: string;
  readonly prompt: string;
  readonly created_at: string;
}

export interface ReportUpdate {
  readonly status: string;
  readonly reason?: string;
  readonly result?: string;
}

export type ClaimOutcome =
  | { readonly claimed: true }
  | { readonly claimed: false; readonly error?: "device_busy" };

export type ReportOutcome =
  | { readonly outcome: "ok" }
  | { readonly outcome: "not_found" | "status_locked" | "invalid_transition" };

export type ProgressOutcome =
  | { readonly outcome: "ok"; readonly seq: number; readonly duplicate: boolean }
  | { readonly outcome: "not_found" | "status_locked" | "invalid_transition" | "seq_conflict" | "seq_out_of_order" };

export interface TaskDependencies {
  authenticate(tokenHash: string): Promise<Device | null>;
  list(device: Device): Promise<TaskRow[]>;
  claim(device: Device, taskId: string): Promise<ClaimOutcome>;
  report(device: Device, taskId: string, update: ReportUpdate): Promise<ReportOutcome>;
  appendProgress(device: Device, event: ProgressEvent): Promise<ProgressOutcome>;
}

type Route =
  | { readonly kind: "list" }
  | { readonly kind: "claim"; readonly taskId: string }
  | { readonly kind: "update"; readonly taskId: string }
  | { readonly kind: "progress" };

/** Room for a full 8000-character result, JSON escaping included. */
const MAX_BODY_BYTES = 16 * 1024;
const MAX_REASON = 500;
const MAX_RESULT = 8000;
const MAX_PROGRESS_TEXT = 2000;
/** The seq column is a 32-bit integer. */
const MAX_SEQ = 2147483647;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const TASK_PATH = /\/tasks(?:\/([^/]+)(\/claim)?)?\/?$/;
const PROGRESS_PATH = /\/progress\/?$/;
const METHOD: Readonly<Record<Route["kind"], string>> = { list: "GET", claim: "POST", update: "PATCH", progress: "POST" };

const NO_STORE = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

function reply(status: number, value: unknown): Response {
  return Response.json(value, { status, headers: NO_STORE });
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** Only the path below the function's base URL matters, so a prefix is allowed. */
export function matchRoute(pathname: string): Route | null {
  if (PROGRESS_PATH.test(pathname)) {return { kind: "progress" };}

  const match = TASK_PATH.exec(pathname);

  if (!match) {return null;}
  const [, id, claim] = match;

  if (id === undefined) {return { kind: "list" };}
  if (!UUID.test(id)) {return null;}

  return claim ? { kind: "claim", taskId: id } : { kind: "update", taskId: id };
}

function bearer(header: string | null): string | null {
  const token = /^Bearer\s+([^\s]+)$/i.exec(header ?? "")?.[1];

  return token && DEVICE_TOKEN.test(token) ? token : null;
}

export type UpdateBody =
  | { readonly ok: true; readonly wire: WireStatus; readonly update: ReportUpdate }
  | { readonly ok: false; readonly error: string };

/** Validates the PATCH body at the boundary. Unknown keys are refused, not ignored. */
export function parseUpdateBody(value: unknown): UpdateBody {
  if (!value || typeof value !== "object" || Array.isArray(value)) {return { ok: false, error: "invalid_request" };}
  const body = value as Record<string, unknown>;
  const allowed = new Set(["status", "reason", "result"]);

  if (Object.keys(body).some(key => !allowed.has(key))) {return { ok: false, error: "invalid_request" };}
  if (typeof body.status !== "string") {return { ok: false, error: "invalid_request" };}
  if (!(REPORTABLE as readonly string[]).includes(body.status)) {return { ok: false, error: "invalid_status" };}
  if (body.reason !== undefined && (typeof body.reason !== "string" || body.reason.length > MAX_REASON)) {
    return { ok: false, error: "invalid_request" };
  }
  if (body.result !== undefined && (typeof body.result !== "string" || body.result.length > MAX_RESULT)) {
    return { ok: false, error: "invalid_request" };
  }

  const wire = body.status as WireStatus;

  return {
    ok: true,
    wire,
    update: {
      status: STORED[wire],
      ...(body.reason !== undefined ? { reason: body.reason as string } : {}),
      ...(body.result !== undefined ? { result: body.result as string } : {}),
    },
  };
}

export type ProgressBody =
  | { readonly ok: true; readonly event: ProgressEvent }
  | { readonly ok: false; readonly error: string };

/**
 * Validates a progress event at the boundary: {task_id, seq, kind, text}, nothing else. The text is
 * bounded by characters (code points, as the table's length() counts them), not bytes.
 */
export function parseProgressBody(value: unknown): ProgressBody {
  if (!value || typeof value !== "object" || Array.isArray(value)) {return { ok: false, error: "invalid_request" };}
  const body = value as Record<string, unknown>;
  const allowed = new Set(["task_id", "seq", "kind", "text"]);

  if (Object.keys(body).some(key => !allowed.has(key))) {return { ok: false, error: "invalid_request" };}
  if (typeof body.task_id !== "string" || !UUID.test(body.task_id)) {return { ok: false, error: "invalid_request" };}
  if (typeof body.seq !== "number" || !Number.isSafeInteger(body.seq) || body.seq < 1 || body.seq > MAX_SEQ) {
    return { ok: false, error: "invalid_request" };
  }
  if (typeof body.kind !== "string") {return { ok: false, error: "invalid_request" };}
  if (!(PROGRESS_KINDS as readonly string[]).includes(body.kind)) {return { ok: false, error: "invalid_kind" };}
  if (typeof body.text !== "string" || body.text.length === 0 || Array.from(body.text).length > MAX_PROGRESS_TEXT) {
    return { ok: false, error: "invalid_request" };
  }

  return {
    ok: true,
    event: { taskId: body.task_id, seq: body.seq, kind: body.kind as ProgressKind, text: body.text },
  };
}

/** Reads RPC answers. Anything outside the documented shapes is an error, never a guess. */
export function parseDevice(value: unknown): Device | null {
  if (value === null) {return null;}
  const row = value as Record<string, unknown>;

  if (typeof row?.device_id === "string" && UUID.test(row.device_id) && typeof row.user_id === "string" && UUID.test(row.user_id)) {
    return { deviceId: row.device_id, userId: row.user_id };
  }
  throw new Error("malformed device answer");
}

export function parseTasks(value: unknown): TaskRow[] {
  if (!Array.isArray(value)) {throw new Error("malformed task list");}

  return value.map(item => {
    const row = item as Record<string, unknown>;

    if (typeof row?.id !== "string" || typeof row.capability !== "string" || typeof row.prompt !== "string"
      || typeof row.created_at !== "string") {
      throw new Error("malformed task row");
    }

    return { id: row.id, capability: row.capability, prompt: row.prompt, created_at: row.created_at };
  });
}

export function parseClaim(value: unknown): ClaimOutcome {
  const row = value as Record<string, unknown> | null;

  if (typeof row?.claimed !== "boolean") {throw new Error("malformed claim answer");}
  if (row.claimed) {return { claimed: true };}

  return row.error === "device_busy" ? { claimed: false, error: "device_busy" } : { claimed: false };
}

export function parseReport(value: unknown): ReportOutcome {
  const row = value as Record<string, unknown> | null;
  const outcome = row?.outcome;

  if (outcome === "ok") {return { outcome: "ok" };}
  if (outcome === "not_found" || outcome === "status_locked" || outcome === "invalid_transition") {return { outcome };}
  throw new Error("malformed report answer");
}

/** Reads a progress answer: ok carries seq and whether it repeated an event already stored. */
export function parseProgress(value: unknown): ProgressOutcome {
  const row = value as Record<string, unknown> | null;
  const outcome = row?.outcome;

  if (outcome === "ok") {
    if (typeof row?.seq !== "number" || typeof row.duplicate !== "boolean") {throw new Error("malformed progress answer");}

    return { outcome: "ok", seq: row.seq, duplicate: row.duplicate };
  }
  if (outcome === "not_found" || outcome === "status_locked" || outcome === "invalid_transition"
    || outcome === "seq_conflict" || outcome === "seq_out_of_order") {
    return { outcome };
  }
  throw new Error("malformed progress answer");
}

type JsonBody = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: string };

/** Content-Type, size and JSON syntax, for every route that takes a body. */
async function readJson(request: Request): Promise<JsonBody> {
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) {
    return { ok: false, error: "content_type_required" };
  }

  const text = await request.text();

  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {return { ok: false, error: "request_too_large" };}

  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, error: "invalid_request" };
  }
}

async function readUpdate(request: Request): Promise<UpdateBody> {
  const body = await readJson(request);

  return body.ok ? parseUpdateBody(body.value) : body;
}

const REFUSALS: Readonly<Record<string, [number, string]>> = {
  invalid_request: [400, "invalid_request"],
  invalid_status: [400, "invalid_status"],
  invalid_kind: [400, "invalid_kind"],
  content_type_required: [415, "content_type_required"],
  request_too_large: [413, "request_too_large"],
  not_found: [404, "not_found"],
  status_locked: [409, "status_locked"],
  invalid_transition: [409, "invalid_transition"],
  seq_conflict: [409, "seq_conflict"],
  seq_out_of_order: [409, "seq_out_of_order"],
};

async function runUpdate(request: Request, deps: TaskDependencies, device: Device, taskId: string): Promise<Response> {
  const parsed = await readUpdate(request);

  if (!parsed.ok) {
    const [status, error] = REFUSALS[parsed.error];

    return reply(status, { error });
  }
  const outcome = await deps.report(device, taskId, parsed.update);

  if (outcome.outcome === "ok") {return reply(200, { status: parsed.wire });}
  const [status, error] = REFUSALS[outcome.outcome];

  return reply(status, { error });
}

async function runProgress(request: Request, deps: TaskDependencies, device: Device): Promise<Response> {
  const body = await readJson(request);

  if (!body.ok) {
    const [status, error] = REFUSALS[body.error];

    return reply(status, { error });
  }
  const parsed = parseProgressBody(body.value);

  if (!parsed.ok) {
    const [status, error] = REFUSALS[parsed.error];

    return reply(status, { error });
  }
  const outcome = await deps.appendProgress(device, parsed.event);

  if (outcome.outcome === "ok") {return reply(200, { seq: outcome.seq, duplicate: outcome.duplicate });}
  const [status, error] = REFUSALS[outcome.outcome];

  return reply(status, { error });
}

export async function handleTasks(request: Request, deps: TaskDependencies): Promise<Response> {
  const route = matchRoute(new URL(request.url).pathname);

  if (!route) {return reply(404, { error: "not_found" });}
  if (request.method !== METHOD[route.kind]) {return reply(405, { error: "method_not_allowed" });}

  const token = bearer(request.headers.get("Authorization"));

  if (!token) {return reply(401, { error: "unauthenticated" });}

  try {
    const device = await deps.authenticate(await sha256Hex(token));

    if (!device) {return reply(401, { error: "unauthenticated" });}

    if (route.kind === "list") {return reply(200, { tasks: await deps.list(device) });}

    if (route.kind === "claim") {
      const outcome = await deps.claim(device, route.taskId);

      if (outcome.claimed) {return reply(200, { claimed: true });}

      return reply(409, outcome.error ? { claimed: false, error: outcome.error } : { claimed: false });
    }

    if (route.kind === "progress") {return await runProgress(request, deps, device);}

    return await runUpdate(request, deps, device, route.taskId);
  } catch {
    return reply(503, { error: "service_unavailable" });
  }
}
