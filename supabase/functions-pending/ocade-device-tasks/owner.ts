/**
 * Owner routes for the website, authenticated by the signed-in user's JWT.
 *
 *   POST /start     queue a task for one of the caller's own, unrevoked devices
 *   POST /control   stop, pause, resume or take over one of the caller's own tasks
 *
 * The device check reads jarvis_devices through a client that carries the user's JWT, so RLS
 * decides ownership. ocade_device_tasks has no authenticated grant; its reads and writes run with
 * the service role inside the function, always filtered by the verified user id.
 */
import { bodyFailure, fail, isRecord, json, readJson } from "../_shared/http.ts";
import { OWNER_ACTIONS, isOwnerAction, ownerVerdict } from "./machine.ts";

const ALLOW = "POST, OPTIONS";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAPABILITY = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const MAX_PROMPT = 16000;
// A 16,000-character prompt can need up to four bytes per character on the wire.
const MAX_START_BYTES = 70_000;

export interface OwnedDevice {
  readonly revoked: boolean;
}

export interface OwnerStore {
  /** The device as the user's own RLS-scoped read sees it, or null when it is not theirs. */
  ownedDevice(userJwt: string, deviceId: string): Promise<OwnedDevice | null>;
  /** Inserts a queued task and returns its id. */
  insertTask(row: { userId: string; deviceId: string; capability: string; prompt: string; now: Date }): Promise<string>;
  /** The task's status when it belongs to this user, or null. */
  ownedStatus(taskId: string, userId: string): Promise<string | null>;
  /** Guarded: true only when the task is this user's and its status still equals `from`. */
  ownerTransition(taskId: string, userId: string, from: string, to: string, now: Date): Promise<boolean>;
}

export interface OwnerDeps {
  readonly owner: OwnerStore;
  /** The user id for a valid user JWT, or null. */
  verifyUser(jwt: string): Promise<string | null>;
  now(): Date;
}

export interface Caller {
  readonly userId: string;
  readonly jwt: string;
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export async function startTask(request: Request, caller: Caller, deps: OwnerDeps): Promise<Response> {
  const parsed = await readJson(request, MAX_START_BYTES);

  if (!parsed.ok) {return bodyFailure(parsed.status, ALLOW);}
  if (!isRecord(parsed.value)) {return fail(400, "invalid_request", ALLOW);}

  const { device_id: deviceId, capability, prompt } = parsed.value;

  if (!isUuid(deviceId)) {return fail(400, "invalid_device", ALLOW);}
  if (typeof capability !== "string" || !CAPABILITY.test(capability)) {return fail(400, "invalid_capability", ALLOW);}
  if (typeof prompt !== "string" || prompt.trim() === "" || prompt.length > MAX_PROMPT) {
    return fail(400, "invalid_prompt", ALLOW);
  }

  const device = await deps.owner.ownedDevice(caller.jwt, deviceId);

  if (!device) {return fail(404, "device_not_found", ALLOW);}
  if (device.revoked) {return fail(409, "device_revoked", ALLOW);}

  const id = await deps.owner.insertTask({ userId: caller.userId, deviceId, capability, prompt, now: deps.now() });

  return json(201, { id, status: "queued" }, ALLOW);
}

export async function controlTask(request: Request, caller: Caller, deps: OwnerDeps): Promise<Response> {
  const parsed = await readJson(request);

  if (!parsed.ok) {return bodyFailure(parsed.status, ALLOW);}
  if (!isRecord(parsed.value)) {return fail(400, "invalid_request", ALLOW);}

  const { task_id: taskId, action } = parsed.value;

  if (!isUuid(taskId)) {return fail(400, "invalid_task", ALLOW);}
  if (!isOwnerAction(action)) {return fail(400, "invalid_action", ALLOW);}

  const current = await deps.owner.ownedStatus(taskId, caller.userId);

  if (current === null) {return fail(404, "task_not_found", ALLOW);}

  const verdict = ownerVerdict(current, action);

  if (!verdict.ok) {return fail(409, verdict.error, ALLOW);}

  const next = OWNER_ACTIONS[action].to;
  const moved = await deps.owner.ownerTransition(taskId, caller.userId, current, next, deps.now());

  if (!moved) {return fail(409, "invalid_transition", ALLOW);}

  return json(200, { id: taskId, status: next }, ALLOW);
}
