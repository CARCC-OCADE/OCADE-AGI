/**
 * Thin fetch wrapper for the OCADE edge functions. It sends the publishable key as
 * `apikey` and, when given, a user or device token as the bearer. It never sends a
 * service key, and a failure carries only the HTTP status and the enumerated `error`
 * code from the body, never the body text, so nothing a server returns reaches a log
 * or a message shown to the user verbatim.
 */

import type { SupabaseConfig } from "./env";

export interface EdgeTarget {
  /** Project URL, without the /functions/v1 path. */
  baseUrl: string;
  publishableKey: string;
  fetchImpl?: typeof fetch;
}

export function edgeTargetFrom(config: SupabaseConfig): EdgeTarget {
  return { baseUrl: config.url, publishableKey: config.publishableKey };
}

export class EdgeError extends Error {
  readonly status: number;
  /**
   * The server's `error` field when it is a short snake_case code or a BYOK_* code, otherwise "unknown".
   * Server text never reaches this field, so a provider key echoed back in an error stays out of it.
   */
  readonly code: string;

  constructor(status: number, code: string) {
    super(`Edge function returned HTTP ${status} (${code}).`);
    this.name = "EdgeError";
    this.status = status;
    this.code = code;
  }
}

export interface EdgeCall {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  /** Appended to the function URL, for example "/tasks". */
  path?: string;
  body?: unknown;
  bearer?: string;
}

// Lowercase snake_case codes, plus the BYOK_* family the provider-key page reports. Uppercase is
// admitted only under that prefix, so a provider key-shaped string cannot pass as a code.
const CODE = /^(?:[a-z_]{1,40}|BYOK_[A-Z_]{1,32})$/;
const TIMEOUT_MS = 15_000;

function errorCodeOf(parsed: unknown): string {
  if (typeof parsed !== "object" || parsed === null) return "unknown";
  const code = (parsed as { error?: unknown }).error;
  return typeof code === "string" && CODE.test(code) ? code : "unknown";
}

export async function callEdge<T>(target: EdgeTarget, functionName: string, call: EdgeCall = {}): Promise<T> {
  const headers: Record<string, string> = {
    apikey: target.publishableKey,
    Accept: "application/json",
  };
  if (call.bearer) headers.Authorization = `Bearer ${call.bearer}`;
  const init: RequestInit = {
    method: call.method ?? "POST",
    headers,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  };
  if (call.body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(call.body);
  }

  const doFetch = target.fetchImpl ?? globalThis.fetch;
  const base = target.baseUrl.replace(/\/+$/, "");
  const response = await doFetch(`${base}/functions/v1/${functionName}${call.path ?? ""}`, init);

  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!response.ok) throw new EdgeError(response.status, errorCodeOf(parsed));
  return parsed as T;
}
