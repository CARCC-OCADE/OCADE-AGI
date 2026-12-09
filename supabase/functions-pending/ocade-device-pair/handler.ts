/**
 * ocade-device-pair: exchanges a one-time website code for a device token.
 *
 * Contract: supabase/contracts/ocade-device-pair.md. Pure logic only: the database calls are
 * injected, so the request rules and the response shapes can be exercised without a project.
 *
 * Two callers, two shapes:
 *   - Browser: body {code}. Binds a device row to the code's account and returns {device}. No token.
 *   - Companion: body {code, device_name, platform}. Completes the pairing and returns {device_id, token}.
 *
 * The device token is generated here, returned once to the companion, and stored only as its
 * SHA-256 hash. Nothing in this file logs, and no response echoes the submitted code.
 */

export const PLATFORMS = ["linux", "macos", "windows"] as const;
export type Platform = (typeof PLATFORMS)[number];

export interface RedeemInput {
  readonly codeHash: string;
  readonly sourceHash: string;
  readonly deviceName: string;
  readonly platform: Platform;
  readonly tokenHash: string;
}

export interface BindInput {
  readonly codeHash: string;
  readonly sourceHash: string;
}

export type PairOutcome =
  | { readonly status: "paired"; readonly deviceId: string }
  | { readonly status: "invalid_code" }
  | { readonly status: "too_many_attempts" };

export type BindOutcome =
  | { readonly status: "bound"; readonly deviceId: string; readonly name: string }
  | { readonly status: "invalid_code" }
  | { readonly status: "too_many_attempts" };

export interface PairDependencies {
  redeem(input: RedeemInput): Promise<PairOutcome>;
  bind(input: BindInput): Promise<BindOutcome>;
}

const MAX_BODY_BYTES = 1024;
const CODE = /^[0-9]{6}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_BYTES = 32;

const NO_STORE = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

function reply(status: number, value: unknown): Response {
  return Response.json(value, { status, headers: NO_STORE });
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** 32 random bytes, base64url without padding. Only its hash is kept server-side. */
export function newDeviceToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES));
  let binary = "";

  for (const byte of bytes) {binary += String.fromCharCode(byte);}

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * The client address, for the per-source failure counter only. It is hashed before it leaves
 * this function.
 *
 * The key is the LAST x-forwarded-for entry: the one the trusted proxy appends. Entries before
 * it are whatever the client sent, so keying on the first entry lets a client rotate its
 * "address" on every guess. Other client headers (cf-connecting-ip included) are ignored, since
 * a client can set them too. Without x-forwarded-for every client shares one bucket, which is a
 * stricter limit, not a looser one.
 */
export async function sourceHash(request: Request): Promise<string> {
  const entries = (request.headers.get("x-forwarded-for") ?? "").split(",").map(entry => entry.trim()).filter(Boolean);
  const appended = entries.length > 0 ? entries[entries.length - 1] : "";

  return sha256Hex(`pair-source:${appended || "unknown"}`);
}

export type Body =
  | { readonly mode: "bind"; readonly code: string }
  | { readonly mode: "redeem"; readonly code: string; readonly deviceName: string; readonly platform: Platform };

/** Validates the body at the boundary. Nothing it rejects is echoed back. */
export function parsePairBody(value: unknown): Body | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {return null;}
  const body = value as Record<string, unknown>;

  if (typeof body.code !== "string" || !CODE.test(body.code)) {return null;}

  const hasName = "device_name" in body;
  const hasPlatform = "platform" in body;

  if (!hasName && !hasPlatform && Object.keys(body).length === 1) {return { mode: "bind", code: body.code };}
  if (!hasName || !hasPlatform) {return null;}

  const name = typeof body.device_name === "string" ? body.device_name.trim() : "";

  if (name.length < 1 || name.length > 64) {return null;}
  if (typeof body.platform !== "string" || !(PLATFORMS as readonly string[]).includes(body.platform)) {return null;}

  return { mode: "redeem", code: body.code, deviceName: name, platform: body.platform as Platform };
}

/** Reads the redeem RPC answer. Anything other than the documented shapes is an error. */
export function parseOutcome(value: unknown): PairOutcome {
  if (!value || typeof value !== "object") {throw new Error("malformed pairing outcome");}
  const row = value as Record<string, unknown>;

  if (row.status === "paired" && typeof row.device_id === "string" && UUID.test(row.device_id)) {
    return { status: "paired", deviceId: row.device_id };
  }
  if (row.status === "invalid_code" || row.status === "too_many_attempts") {return { status: row.status };}
  throw new Error("malformed pairing outcome");
}

/** Reads the bind RPC answer. Only the device id and name ever leave the database for the browser. */
export function parseBindOutcome(value: unknown): BindOutcome {
  if (!value || typeof value !== "object") {throw new Error("malformed bind outcome");}
  const row = value as Record<string, unknown>;

  if (row.status === "bound") {
    const device = row.device as Record<string, unknown> | undefined;

    if (device && typeof device.id === "string" && UUID.test(device.id) && typeof device.name === "string") {
      return { status: "bound", deviceId: device.id, name: device.name };
    }
  }
  if (row.status === "invalid_code" || row.status === "too_many_attempts") {return { status: row.status };}
  throw new Error("malformed bind outcome");
}

async function bindFlow(request: Request, deps: PairDependencies, code: string): Promise<Response> {
  const outcome = await deps.bind({ codeHash: await sha256Hex(code), sourceHash: await sourceHash(request) });

  if (outcome.status === "bound") {return reply(200, { device: { id: outcome.deviceId, name: outcome.name } });}
  if (outcome.status === "too_many_attempts") {return reply(429, { error: "too_many_attempts" });}

  return reply(401, { error: "invalid_code" });
}

async function redeemFlow(
  request: Request,
  deps: PairDependencies,
  body: Extract<Body, { mode: "redeem" }>,
): Promise<Response> {
  const token = newDeviceToken();
  const outcome = await deps.redeem({
    codeHash: await sha256Hex(body.code),
    sourceHash: await sourceHash(request),
    deviceName: body.deviceName,
    platform: body.platform,
    tokenHash: await sha256Hex(token),
  });

  if (outcome.status === "paired") {return reply(200, { device_id: outcome.deviceId, token });}
  if (outcome.status === "too_many_attempts") {return reply(429, { error: "too_many_attempts" });}

  return reply(401, { error: "invalid_code" });
}

export async function handlePair(request: Request, deps: PairDependencies): Promise<Response> {
  if (request.method !== "POST") {return reply(405, { error: "method_not_allowed" });}

  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) {
    return reply(415, { error: "content_type_required" });
  }

  const text = await request.text();

  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {return reply(413, { error: "request_too_large" });}

  let value: unknown;

  try { value = JSON.parse(text); } catch { return reply(400, { error: "invalid_request" }); }

  const body = parsePairBody(value);

  if (!body) {return reply(400, { error: "invalid_request" });}

  try {
    return body.mode === "bind" ? await bindFlow(request, deps, body.code) : await redeemFlow(request, deps, body);
  } catch {
    return reply(503, { error: "service_unavailable" });
  }
}
