/**
 * Shapes the site relies on from the Supabase backend.
 *
 * The edge functions are NOT deployed. Their contracts live under
 * supabase/functions-pending/ (ocade-account-delete, ocade-device-pair and
 * ocade-device-tasks each have a README; ocade-provider-keys and jarvis_devices
 * have none). Until a function is deployed, the site shows a "not connected yet"
 * state for it (see function-errors.ts).
 *
 * Where the site's request or response shape differs from those READMEs, the
 * difference is noted on the constant or interface below.
 */

export const FUNCTION_ACCOUNT_DELETE = "ocade-account-delete";
export const FUNCTION_DEVICE_PAIR = "ocade-device-pair";
export const FUNCTION_DEVICE_TASKS = "ocade-device-tasks";
export const FUNCTION_PROVIDER_KEYS = "ocade-provider-keys";

/**
 * RPC (not an edge function). The signed-in user's session asks for a six-digit pairing code,
 * which the companion then redeems. Defined in supabase/contracts/ocade-device-pair.md.
 * It returns the code as text, and only the caller's response carries the plain code.
 */
export const RPC_ISSUE_PAIRING_CODE = "ocade_issue_device_pairing_code";

export const ACCOUNT_DELETE_CONFIRMATION = "DELETE";

export interface AccountDeleteRequest {
  confirmation: typeof ACCOUNT_DELETE_CONFIRMATION;
}

/** Per ocade-account-delete/README.md, a 200 means the auth user is gone. */
export interface AccountDeleteResponse {
  deleted: boolean;
}

/**
 * Browser mode of ocade-device-pair, as defined in supabase/contracts/ocade-device-pair.md:
 * the body is `{ code }` and the response is `{ device: { id, name } }`. The browser never
 * receives a token; the companion's redemption (companion mode) is the only path that does.
 * supabase/functions-pending/ocade-device-pair/README.md describes companion mode only and
 * defers to the contract where they differ, so it does not change this shape.
 */
export interface DevicePairRequest {
  code: string;
}

export interface DevicePairResponse {
  device: { id: string; name: string };
}

/**
 * UNCONFIRMED web-side shapes. ocade-device-tasks/README.md defines only the device
 * API (device-token auth: GET /tasks, POST /tasks/{id}/claim, PATCH /tasks/{id}).
 * It defines no browser-side start, control or stream endpoint, so these bodies are
 * a placeholder for the function owner to confirm or replace.
 */
export interface TaskStartRequest {
  action: "start";
  instruction: string;
  mode: "standard" | "swarm";
  runMode: "live" | "background";
}

export interface TaskControlRequest {
  action: "control";
  taskId: string;
  control: "stop" | "pause" | "resume" | "takeOver";
}

export interface TaskStartResponse {
  taskId: string;
}

export type ProviderKeyId = "anthropic" | "openai" | "openrouter";

export interface ProviderKeyRequest {
  provider: ProviderKeyId;
  apiKey: string;
}

/** The server returns only the last four characters; the full key is never echoed back. */
export interface ProviderKeyResponse {
  provider: ProviderKeyId;
  lastFour: string;
}

/** Columns selected from jarvis_devices. RLS limits rows to the signed-in user's devices. */
export const DEVICE_COLUMNS = "id,name,platform,status,last_seen_at" as const;

export interface JarvisDevice {
  id: string;
  name: string;
  platform: string;
  status: string;
  last_seen_at: string | null;
}
