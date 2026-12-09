/**
 * Response and request helpers for the device and account functions.
 *
 * Every error body is `{ "error": "<stable_code>" }`. Bodies never carry a stack trace, a submitted
 * code or token, or an upstream response. Browser routes accept only the site origin. Companion
 * routes send no Origin header, so a missing Origin is allowed there and a foreign one is refused.
 */

export const SITE_ORIGIN = "https://ocade.in";
export const MAX_JSON_BYTES = 4096;

const COMMON_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage",
  Vary: "Origin",
};

function headersFor(allowMethods: string): Record<string, string> {
  return { ...COMMON_HEADERS, "Access-Control-Allow-Methods": allowMethods };
}

export function json(status: number, body: unknown, allowMethods = "POST, OPTIONS"): Response {
  return Response.json(body, { status, headers: headersFor(allowMethods) });
}

export function fail(status: number, code: string, allowMethods?: string): Response {
  return json(status, { error: code }, allowMethods);
}

export function preflight(allowMethods: string): Response {
  return new Response(null, { status: 204, headers: headersFor(allowMethods) });
}

/** Browser routes need the site origin. Companion routes need no origin, but refuse a foreign one. */
export function originAllowed(request: Request, browserOnly: boolean): boolean {
  const origin = request.headers.get("Origin");

  if (origin === null) {return !browserOnly;}

  return origin === SITE_ORIGIN;
}

/** The refusal for a body readJson could not accept: 413 when too large, otherwise 400. */
export function bodyFailure(status: 400 | 413, allowMethods?: string): Response {
  return status === 413 ? fail(413, "request_too_large", allowMethods) : fail(400, "invalid_request", allowMethods);
}

export function bearerToken(request: Request): string | null {
  return /^Bearer\s+(\S+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1] ?? null;
}

export type ParsedJson = { ok: true; value: unknown } | { ok: false; status: 400 | 413 };

/** An empty body parses to undefined, so each caller refuses it with its own stable code. */
export async function readJson(request: Request, maxBytes = MAX_JSON_BYTES): Promise<ParsedJson> {
  const text = await request.text();

  if (new TextEncoder().encode(text).length > maxBytes) {return { ok: false, status: 413 };}
  if (text.trim() === "") {return { ok: true, value: undefined };}

  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400 };
  }
}

/**
 * The address the gateway appended last. Earlier entries in X-Forwarded-For are client-supplied
 * and would let a caller rotate its throttle bucket.
 */
export function clientAddress(request: Request): string {
  const entries = (request.headers.get("x-forwarded-for") ?? "").split(",");

  return entries[entries.length - 1]?.trim() || "unknown";
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
