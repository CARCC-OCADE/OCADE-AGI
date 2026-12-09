/**
 * Shapes the site relies on from the Supabase backend. Edge functions and the
 * device table are NOT in this repository yet (ocade-account-delete has a README
 * under supabase/functions-pending; ocade-device-pair, ocade-provider-keys and
 * jarvis_devices have none). Everything here is an assumption to be confirmed
 * against those definitions before launch.
 */

export const FUNCTION_ACCOUNT_DELETE = "ocade-account-delete";
export const FUNCTION_DEVICE_PAIR = "ocade-device-pair";
export const FUNCTION_PROVIDER_KEYS = "ocade-provider-keys";

export const ACCOUNT_DELETE_CONFIRMATION = "DELETE";

export interface AccountDeleteRequest {
  confirmation: typeof ACCOUNT_DELETE_CONFIRMATION;
}

export interface DevicePairRequest {
  code: string;
}

export interface DevicePairResponse {
  device: { id: string; name: string };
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
