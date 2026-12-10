/**
 * Typed calls to the pending OCADE edge functions, matching the handler.ts files on
 * claude/ocade-backend-pending. Inputs are validated here before any request is sent,
 * so a malformed value never leaves the browser.
 */

import {
  ACCOUNT_DELETE_CONFIRMATION,
  DEVICE_TASK_STATUSES,
  FUNCTION_ACCOUNT_DELETE,
  FUNCTION_DEVICE_PAIR,
  FUNCTION_DEVICE_TASKS,
  FUNCTION_PROVIDER_KEYS,
  type AccountDeleteRequest,
  type AccountDeleteResponse,
  type DevicePairStartResponse,
  type DeviceTask,
  type DeviceTaskStatus,
  type DeviceTasksResponse,
  type PauseCheckResponse,
  type ProviderKeyRequest,
  type ProviderKeyStatus,
} from "./contracts";
import { callEdge, EdgeError, type EdgeTarget } from "./edge";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_REASON = 500;
/** Same rule as the server handler: a provider key is 20 to 256 URL-safe characters. */
const PROVIDER_KEY = /^[A-Za-z0-9_-]{20,256}$/;

export class InvalidInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInputError";
  }
}

export interface PairingCode {
  code: string;
  expiresAt: Date;
}

/**
 * Asks for a new six-digit pairing code for the signed-in user. The companion enters
 * it; this page never submits a code, so the code is spent only once, by the companion.
 */
export async function startDevicePairing(target: EdgeTarget, accessToken: string): Promise<PairingCode> {
  const response = await callEdge<DevicePairStartResponse>(target, FUNCTION_DEVICE_PAIR, {
    path: "/start",
    bearer: accessToken,
  });
  const expiresAt = new Date(response.expires_at);
  if (!/^\d{6}$/.test(response.code) || Number.isNaN(expiresAt.getTime())) {
    throw new Error("The pairing service returned an unexpected answer.");
  }
  return { code: response.code, expiresAt };
}

function requireUuid(value: string): string {
  if (!UUID.test(value)) throw new InvalidInputError("Task ids are UUIDs.");
  return value;
}

/** Queued tasks for one paired device, oldest first. `deviceToken` is the companion's token. */
export async function listQueuedTasks(target: EdgeTarget, deviceToken: string): Promise<DeviceTask[]> {
  const response = await callEdge<DeviceTasksResponse>(target, FUNCTION_DEVICE_TASKS, {
    method: "GET",
    path: "/tasks",
    bearer: deviceToken,
  });
  if (!Array.isArray(response.tasks)) throw new Error("The task service returned an unexpected answer.");
  return response.tasks;
}

/** True when this call won the claim. A 409 means another claim or a state change got there first. */
export async function claimTask(target: EdgeTarget, deviceToken: string, taskId: string): Promise<boolean> {
  try {
    const response = await callEdge<{ claimed: boolean }>(target, FUNCTION_DEVICE_TASKS, {
      path: `/tasks/${requireUuid(taskId)}/claim`,
      bearer: deviceToken,
    });
    return response.claimed === true;
  } catch (err) {
    if (err instanceof EdgeError && err.status === 409) return false;
    throw err;
  }
}

export async function updateTaskStatus(
  target: EdgeTarget,
  deviceToken: string,
  taskId: string,
  status: DeviceTaskStatus,
  reason?: string,
): Promise<void> {
  if (!(DEVICE_TASK_STATUSES as readonly string[]).includes(status)) {
    throw new InvalidInputError("Unknown task status.");
  }
  if (reason !== undefined && reason.length > MAX_REASON) {
    throw new InvalidInputError(`Reasons are at most ${MAX_REASON} characters.`);
  }
  await callEdge<unknown>(target, FUNCTION_DEVICE_TASKS, {
    method: "PATCH",
    path: `/tasks/${requireUuid(taskId)}`,
    bearer: deviceToken,
    body: reason === undefined ? { status } : { status, reason },
  });
}

/** Whether this device's kill switches are engaged. The companion checks it before running a task. */
export async function checkDevicePaused(target: EdgeTarget, deviceToken: string): Promise<boolean> {
  const response = await callEdge<PauseCheckResponse>(target, FUNCTION_DEVICE_TASKS, {
    path: "/pause-check",
    bearer: deviceToken,
  });
  return response.paused === true;
}

export interface ScheduledDeletion {
  purgeAfter: Date;
}

/**
 * Schedules deletion of the signed-in account. The server answers 202 once the request
 * is recorded; the account is removed after its grace period, not by this call. Resolves
 * only for that answer.
 */
export async function deleteAccount(target: EdgeTarget, accessToken: string): Promise<ScheduledDeletion> {
  const body: AccountDeleteRequest = { confirmation: ACCOUNT_DELETE_CONFIRMATION };
  const response = await callEdge<AccountDeleteResponse>(target, FUNCTION_ACCOUNT_DELETE, {
    body,
    bearer: accessToken,
  });
  const purgeAfter = new Date(response.purge_after);
  if (response.status !== "deletion_scheduled" || Number.isNaN(purgeAfter.getTime())) {
    throw new Error("The account deletion was not confirmed.");
  }
  return { purgeAfter };
}

export function isProviderKeyFormat(key: string): boolean {
  return PROVIDER_KEY.test(key);
}

/** Whether the signed-in user has a provider key saved, and its last four characters. */
export async function loadProviderKeyStatus(target: EdgeTarget, accessToken: string): Promise<ProviderKeyStatus> {
  return callEdge<ProviderKeyStatus>(target, FUNCTION_PROVIDER_KEYS, { method: "GET", bearer: accessToken });
}

/** The body carries the key and nothing else; the server takes the account from the JWT. */
export async function saveProviderKey(target: EdgeTarget, accessToken: string, key: string): Promise<ProviderKeyStatus> {
  if (!isProviderKeyFormat(key)) throw new InvalidInputError("Provider keys are 20 to 256 URL-safe characters.");
  const body: ProviderKeyRequest = { key };
  return callEdge<ProviderKeyStatus>(target, FUNCTION_PROVIDER_KEYS, { method: "POST", body, bearer: accessToken });
}

export async function revokeProviderKey(target: EdgeTarget, accessToken: string): Promise<ProviderKeyStatus> {
  return callEdge<ProviderKeyStatus>(target, FUNCTION_PROVIDER_KEYS, { method: "DELETE", bearer: accessToken });
}
