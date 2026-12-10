/**
 * ocade-device-tasks request handler. Two credential families, never mixed on one route.
 *
 * Device routes (device token from ocade-device-pair; the companion sends no Origin):
 *   GET   /tasks                 queued tasks for this device, oldest first, at most 20
 *   POST  /tasks/{id}/claim      queued -> claimed, guarded, once
 *   GET   /tasks/{id}            this task's current status (how a device sees pause, resume, stop)
 *   PATCH /tasks/{id}            report running, completed, failed, denied, stopped or handed_over
 *   POST  /pause-check           whether this device's kill switches are engaged
 *
 * Owner routes (the website's user JWT; site Origin required), in owner.ts:
 *   POST  /start                 queue a task for one of the caller's devices
 *   POST  /control               stop, pause, resume or take over one of the caller's tasks
 *
 * A present foreign Origin is refused everywhere. Dependencies are injected so the Node tests
 * drive the same handler the edge function runs.
 */
import { sha256Hex } from "../_shared/crypto.ts";
import { bearerToken, bodyFailure, fail, isRecord, json, originAllowed, preflight, readJson } from "../_shared/http.ts";
import { controlKeysFor, isReportable, reportVerdict } from "./machine.ts";
import { controlTask, startTask, type Caller, type OwnerDeps } from "./owner.ts";

const MAX_LIST = 20;
const MAX_REASON = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOW = {
  list: "GET, OPTIONS",
  post: "POST, OPTIONS",
  item: "GET, PATCH, OPTIONS",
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

export interface TaskDeps extends OwnerDeps {
  readonly store: TaskStore;
}

type DeviceRoute =
  | { readonly kind: "list" }
  | { readonly kind: "claim"; readonly taskId: string }
  | { readonly kind: "item"; readonly taskId: string }
  | { readonly kind: "pause" };

type OwnerRoute = { readonly kind: "start" } | { readonly kind: "control" };

type Route = DeviceRoute | OwnerRoute;

const OWNER_PATHS: Readonly<Record<string, OwnerRoute>> = {
  "/start": { kind: "start" },
  "/control": { kind: "control" },
};

/** Parses the path after the function name. Returns null for an unknown path. */
function routeOf(pathname: string): Route | null {
  const tail = pathname.replace(/^.*?\/ocade-device-tasks(?=\/|$)/, "").replace(/\/+$/, "");

  if (tail === "/tasks") {return { kind: "list" };}
  if (tail === "/pause-check") {return { kind: "pause" };}
  if (Object.hasOwn(OWNER_PATHS, tail)) {return OWNER_PATHS[tail];}

  const item = /^\/tasks\/([^/]+)(\/claim)?$/.exec(tail);

  if (!item || !UUID.test(item[1])) {return null;}

  return item[2] ? { kind: "claim", taskId: item[1] } : { kind: "item", taskId: item[1] };
}

/** The methods each route accepts, in Allow-Methods form. */
const ALLOW_FOR: Readonly<Record<Route["kind"], string>> = {
  list: ALLOW.list,
  claim: ALLOW.post,
  item: ALLOW.item,
  pause: ALLOW.post,
  start: ALLOW.post,
  control: ALLOW.post,
};

/** Owner routes are browser-only: they need the site Origin. Device routes need none. */
const BROWSER_ONLY: ReadonlySet<Route["kind"]> = new Set(["start", "control"]);

function isOwnerRoute(route: Route): route is OwnerRoute {
  return BROWSER_ONLY.has(route.kind);
}

export async function handleDeviceTasks(request: Request, deps: TaskDeps): Promise<Response> {
  const route = routeOf(new URL(request.url).pathname);

  if (!route) {return fail(404, "not_found", ALLOW.post);}

  const allow = ALLOW_FOR[route.kind];
  const methods = allow.split(", ").filter((method) => method !== "OPTIONS");

  if (request.method === "OPTIONS") {return preflight(allow);}
  if (!originAllowed(request, isOwnerRoute(route))) {return fail(403, "origin_not_allowed", allow);}
  if (!methods.includes(request.method)) {return fail(405, "method_not_allowed", allow);}

  const token = bearerToken(request);

  if (isOwnerRoute(route)) {
    const userId = token ? await deps.verifyUser(token) : null;

    if (!token || !userId) {return fail(401, "authentication_required", allow);}

    return await OWNER_HANDLERS[route.kind](request, { userId, jwt: token }, deps);
  }

  const device = token ? await deps.store.identify(await sha256Hex(token)) : null;

  if (!device) {return fail(401, "unauthenticated", allow);}

  return await DEVICE_HANDLERS[route.kind](request, device, route, deps);
}

type OwnerHandler = (request: Request, caller: Caller, deps: TaskDeps) => Promise<Response>;

const OWNER_HANDLERS: Readonly<Record<OwnerRoute["kind"], OwnerHandler>> = {
  start: startTask,
  control: controlTask,
};

type DeviceHandler = (request: Request, device: DeviceIdentity, route: DeviceRoute, deps: TaskDeps) => Promise<Response>;

/** One handler per device route kind. Each reads only the route fields it needs. */
const DEVICE_HANDLERS: Readonly<Record<DeviceRoute["kind"], DeviceHandler>> = {
  list: (_request, device, _route, deps) => list(device, deps),
  claim: (_request, device, route, deps) => claim(device, (route as { taskId: string }).taskId, deps),
  item: (request, device, route, deps) => {
    const { taskId } = route as { taskId: string };

    return request.method === "GET" ? statusOf(device, taskId, deps) : report(request, device, taskId, deps);
  },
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

async function statusOf(device: DeviceIdentity, taskId: string, deps: TaskDeps): Promise<Response> {
  const status = await deps.store.statusOf(taskId, device.deviceId);

  if (status === null) {return fail(404, "task_not_found", ALLOW.item);}

  return json(200, { id: taskId, status }, ALLOW.item);
}

async function report(request: Request, device: DeviceIdentity, taskId: string, deps: TaskDeps): Promise<Response> {
  const parsed = await readJson(request);

  if (!parsed.ok) {return bodyFailure(parsed.status, ALLOW.item);}
  if (!isRecord(parsed.value)) {return fail(400, "invalid_request", ALLOW.item);}

  const { status } = parsed.value;
  const reason = parsed.value.reason ?? null;

  if (!isReportable(status)) {return fail(400, "invalid_status", ALLOW.item);}
  if (reason !== null && (typeof reason !== "string" || reason.length > MAX_REASON)) {
    return fail(400, "invalid_reason", ALLOW.item);
  }

  const current = await deps.store.statusOf(taskId, device.deviceId);

  if (current === null) {return fail(404, "task_not_found", ALLOW.item);}

  const verdict = reportVerdict(current, status);

  if (!verdict.ok) {return fail(409, verdict.error, ALLOW.item);}

  const moved = await deps.store.transition(taskId, device.deviceId, current, status, reason, deps.now());

  if (!moved) {return fail(409, "invalid_transition", ALLOW.item);}

  return json(200, { id: taskId, status }, ALLOW.item);
}

async function pauseCheck(device: DeviceIdentity, deps: TaskDeps): Promise<Response> {
  const paused = await deps.store.pausedKeys(controlKeysFor(device.kind));

  return json(200, { paused: paused.length > 0 }, ALLOW.post);
}
