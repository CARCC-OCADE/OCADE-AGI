/**
 * Shapes the site relies on from the Supabase backend. The source of truth is the
 * handler.ts files on claude/ocade-backend-pending (pending, not deployed). Wire
 * names are snake_case; the page uses camelCase.
 */

export const FUNCTION_ACCOUNT_DELETE = "ocade-account-delete";
export const FUNCTION_DEVICE_PAIR = "ocade-device-pair";
export const FUNCTION_DEVICE_TASKS = "ocade-device-tasks";
export const FUNCTION_PROVIDER_KEYS = "ocade-provider-keys";

export const ACCOUNT_DELETE_CONFIRMATION = "DELETE";

export interface AccountDeleteRequest {
  confirmation: typeof ACCOUNT_DELETE_CONFIRMATION;
}

/** 202 answer: deletion is scheduled behind a grace period, not finished. */
export interface AccountDeleteResponse {
  status: "deletion_scheduled";
  deletion_requested_at: string;
  purge_after: string;
}

/**
 * Answer of POST ocade-device-pair/start, sent with the user's JWT. The site shows the
 * code; the companion submits it to the function root, and the token goes to the
 * companion only.
 */
export interface DevicePairStartResponse {
  code: string;
  expires_at: string;
}

/** Actions of POST ocade-device-tasks/control, as the wire names them. */
export const TASK_CONTROL_ACTIONS = ["stop", "pause", "resume", "take_over"] as const;
export type TaskControlAction = (typeof TASK_CONTROL_ACTIONS)[number];

/** Body of POST ocade-device-tasks/start, sent with the user's JWT. */
export interface StartTaskRequest {
  device_id: string;
  capability: string;
  prompt: string;
}

/** Answer of POST ocade-device-tasks/start: the id the control route takes. */
export interface StartTaskResponse {
  id: string;
  status: "queued";
}

/** The one capability the companion allows by default (apps/companion config `capabilities`). */
export const TASK_CAPABILITY = "chat.run";

/** Body of POST ocade-device-tasks/control, sent with the user's JWT. */
export interface ControlTaskRequest {
  task_id: string;
  action: TaskControlAction;
}

/** Answer of POST ocade-device-tasks/pause-check. */
export interface PauseCheckResponse {
  paused: boolean;
}

export const DEVICE_TASK_STATUSES = ["running", "completed", "failed", "denied", "stopped", "handed_over"] as const;
export type DeviceTaskStatus = (typeof DEVICE_TASK_STATUSES)[number];

export interface DeviceTask {
  id: string;
  capability: string;
  prompt: string;
  created_at: string;
}

export interface DeviceTasksResponse {
  tasks: DeviceTask[];
}

/** Body of ocade-provider-keys POST. Only the key is sent; the handler has no provider field. */
export interface ProviderKeyRequest {
  key: string;
}

/**
 * Answer of GET, POST and DELETE ocade-provider-keys. The server returns only the last
 * four characters; the full key is never echoed back.
 */
export interface ProviderKeyStatus {
  configured: boolean;
  lastFour?: string;
  updatedAt?: string;
}

/**
 * Columns selected from jarvis_devices. RLS limits rows to the signed-in user's devices.
 * Only columns that exist on the live table are read: `status` and `kind` do not.
 */
export const DEVICE_COLUMNS = "id,name,platform,last_seen_at" as const;

export interface JarvisDevice {
  id: string;
  name: string;
  platform: string;
  last_seen_at: string | null;
}

/**
 * Row shape of ocade_list_account_sessions (see supabase/migrations/20260902172411).
 * It carries no token or refresh material.
 */
export interface AccountSession {
  session_id: string;
  created_at: string;
  last_seen_at: string | null;
  expires_at: string | null;
  assurance: string | null;
  user_agent: string | null;
  ip_address: string | null;
}
