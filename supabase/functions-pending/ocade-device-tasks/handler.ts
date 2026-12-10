/**
 * ocade-device-tasks request handler. Every route except preflight needs a device token.
 *
 *   GET   /tasks                 queued tasks for this device, oldest first, at most 20
 *   POST  /tasks/{id}/claim      queued -> claimed, guarded, once
 *   PATCH /tasks/{id}            report running, completed, failed, denied, stopped or handed_over
 *   POST  /pause-check           whether this device's kill switches are engaged
 *
 * The companion sends no Origin. A present foreign Origin is refused. Dependencies are injected so
 * the Node tests drive the same handler the edge function runs.
 */
import { sha256Hex } from "../_shared/crypto.ts";
import { bearerToken, bodyFailure, fail, isRecord, json, originAllowed, preflight, readJson } from "../_shared/http.ts";
import { controlKeysFor, isReportable, reportVerdict } from "./machine.ts";

const MAX_LIST = 20;
const MAX_REASON = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOW = {
  list: "GET, OPTIONS",
  post: "POST, OPTIONS",
  patch: "PATCH, OPTIONS",
} as const;

export interface DeviceIdentity {
  readonly deviceId: string;
  readonly userId: string;
  readonly kind: string;
}

export interface QueuedTask {
  readonly id: string;
  readonly capability: string;
  readonly prompt: string;
  readonly created_at: string;
}

export interface TaskStore {
  /** The device for an unrevoked token whose device is not revoked, or null. */
  identify(tokenHash: string): Promise<DeviceIdentity | null>;
  listQueued(deviceId: string, limit: number): Promise<QueuedTask[]>;
  /** Guarded: true only when the task was queued for this device. */
  claim(taskId: string, deviceId: string, now: Date): Promise<boolean>;
  /** The task's status when it belongs to this device, or null. */
  statusOf(taskId: string, deviceId: string): Promise<string | null>;
  /** Guarded: true only when the status still equals `from`. */
  transition(taskId: string, deviceId: string, from: string, to: string, reason: string | null, now: Date): Promise<boolean>;
  /** The subset of control keys that are paused. */
  pausedKeys(keys: readonly string[]): Promise<string[]>;
}

export interface TaskDeps {
  readonly store: TaskStore;
  now(): Date;
}

type Route =
  | { readonly kind: "list" }
  | { readonly kind: "claim"; readonly taskId: string }
  | { readonly kind: "report"; readonly taskId: string }
  | { readonly kind: "pause" };

/** Parses the path after the function name. Returns null for an unknown path. */
function routeOf(pathname: string): Route | null {
  const tail = pathname.replace(/^.*?\/ocade-device-tasks(?=\/|$)/, "").replace(/\/+$/, "");

  if (tail === "/tasks") {return { kind: "list" };}
  if (tail === "/pause-check") {return { kind: "pause" };}

  const item = /^\/tasks\/([^/]+)(\/claim)?$/.exec(tail);

  if (!item || !UUID.test(item[1])) {return null;}

  return item[2] ? { kind: "claim", taskId: item[1] } : { kind: "report", taskId: item[1] };
}

function allowFor(route: Route): string {
  if (route.kind === "list") {return ALLOW.list;}
  if (route.kind === "report") {return ALLOW.patch;}

  return ALLOW.post;
}

const EXPECTED_METHOD: Readonly<Record<Route["kind"], string>> = {
  list: "GET",
  claim: "POST",
  pause: "POST",
  report: "PATCH",
};

export async function handleDeviceTasks(request: Request, deps: TaskDeps): Promise<Response> {
  const route = routeOf(new URL(request.url).pathname);

  if (!route) {return fail(404, "not_found", ALLOW.post);}
  if (request.method === "OPTIONS") {return preflight(allowFor(route));}
  if (!originAllowed(request, false)) {return fail(403, "origin_not_allowed", allowFor(route));}
  if (request.method !== EXPECTED_METHOD[route.kind]) {return fail(405, "method_not_allowed", allowFor(route));}

  const token = bearerToken(request);
  const device = token ? await deps.store.identify(await sha256Hex(token)) : null;

  if (!device) {return fail(401, "unauthenticated", allowFor(route));}

  return await ROUTE_HANDLERS[route.kind](request, device, route, deps);
}

type RouteHandler = (request: Request, device: DeviceIdentity, route: Route, deps: TaskDeps) => Promise<Response>;

/** One handler per route kind. Each reads only the route fields it needs. */
const ROUTE_HANDLERS: Readonly<Record<Route["kind"], RouteHandler>> = {
  list: (_request, device, _route, deps) => list(device, deps),
  claim: (_request, device, route, deps) => claim(device, (route as { taskId: string }).taskId, deps),
  report: (request, device, route, deps) => report(request, device, (route as { taskId: string }).taskId, deps),
  pause: (_request, device, _route, deps) => pauseCheck(device, deps),
};

async function list(device: DeviceIdentity, deps: TaskDeps): Promise<Response> {
  const tasks = await deps.store.listQueued(device.deviceId, MAX_LIST);

  return json(200, { tasks }, ALLOW.list);
}

async function claim(device: DeviceIdentity, taskId: string, deps: TaskDeps): Promise<Response> {
  const won = await deps.store.claim(taskId, device.deviceId, deps.now());

  return won ? json(200, { claimed: true }, ALLOW.post) : json(409, { claimed: false }, ALLOW.post);
}

async function report(request: Request, device: DeviceIdentity, taskId: string, deps: TaskDeps): Promise<Response> {
  const parsed = await readJson(request);

  if (!parsed.ok) {return bodyFailure(parsed.status, ALLOW.patch);}
  if (!isRecord(parsed.value)) {return fail(400, "invalid_request", ALLOW.patch);}

  const { status } = parsed.value;
  const reason = parsed.value.reason ?? null;

  if (!isReportable(status)) {return fail(400, "invalid_status", ALLOW.patch);}
  if (reason !== null && (typeof reason !== "string" || reason.length > MAX_REASON)) {
    return fail(400, "invalid_reason", ALLOW.patch);
  }

  const current = await deps.store.statusOf(taskId, device.deviceId);

  if (current === null) {return fail(404, "task_not_found", ALLOW.patch);}

  const verdict = reportVerdict(current, status);

  if (!verdict.ok) {return fail(409, verdict.error, ALLOW.patch);}

  const moved = await deps.store.transition(taskId, device.deviceId, current, status, reason, deps.now());

  if (!moved) {return fail(409, "invalid_transition", ALLOW.patch);}

  return json(200, { id: taskId, status }, ALLOW.patch);
}

async function pauseCheck(device: DeviceIdentity, deps: TaskDeps): Promise<Response> {
  const paused = await deps.store.pausedKeys(controlKeysFor(device.kind));

  return json(200, { paused: paused.length > 0 }, ALLOW.post);
}
