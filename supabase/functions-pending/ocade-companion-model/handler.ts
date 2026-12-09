/**
 * OpenAI-compatible companion model proxy: POST /v1/chat/completions.
 *
 * Auth: a short-lived Supabase access token, verified by the Auth server, plus an enrolled,
 * unrevoked device (jarvis_devices) owned by the same user.
 *
 * Routing: if the user stored a Gemini key (BYOK), the request goes only to Google with that
 * key. A BYOK failure is returned to the caller and never spends a company key. Otherwise the
 * request goes to the highest-priority active registry model, after the commercial allowance
 * check.
 *
 * Failover (company route) follows ocade-intelligence's policy: a key the provider refuses
 * moves to the next key slot, provider or transport failure moves to the next provider, and
 * 429 is project quota, so keys are never rotated to get past it.
 *
 * Logs carry enumerated fields only: no prompt, no key, no upstream body, no user id.
 *
 * This module holds the whole flow and takes every side effect through `CompanionEnvironment`,
 * so the function's index.ts is only wiring. That keeps the routing rules testable.
 */
import {
  buildUpstreamCall,
  parseChatRequest,
  parseUpstreamResponse,
  providerErrorReason,
  upstreamDecision,
  WIRE_FORMATS,
  type ChatRequest,
  type UpstreamCall,
  type WireFormat,
} from "../_shared/adapters.ts";

/** Every side effect the companion flow needs. index.ts supplies the real ones; tests supply fakes. */
export interface CompanionEnvironment {
  /** The Auth server's answer for a bearer token: the user id, or null when refused. */
  verifyToken(token: string): Promise<string | null>;
  /** GET /rest/v1/<pathAndQuery> with the service role. */
  serviceGet(pathAndQuery: string): Promise<unknown>;
  /** POST /rest/v1/rpc/<name> with the service role. */
  serviceRpc(name: string, body: Record<string, unknown>): Promise<unknown>;
  /** A secret by its exact env name. Empty string when unset. */
  secret(name: string): string;
  /** The only network path to a provider. */
  upstream(url: string, init: RequestInit): Promise<Response>;
  /** Enumerated fields only. */
  log(fields: Record<string, string | number>): void;
}

const COMPANION_PATH = "/v1/chat/completions";
const DEVICE_HEADER = "x-ocade-device-id";
const MAX_BODY_BYTES = 256 * 1024;
const UPSTREAM_TIMEOUT_MS = 25_000;
/** A whole answer at the largest output the adapters allow fits well inside this; anything past it is not an answer. */
const MAX_UPSTREAM_BYTES = 1024 * 1024;
const GOOGLE_ORIGIN = "https://generativelanguage.googleapis.com";
const GEMINI_MODEL_PATH = "/v1beta/models/";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SECRET_PREFIX = /^[A-Z][A-Z0-9_]{2,60}$/;
const SLOT_SUFFIXES = ["PRIMARY", "SECONDARY", "TERTIARY"] as const;

const NO_STORE = { "Cache-Control": "no-store" };

const MESSAGES = new Map<string, string>([
  ["authentication_required", "Sign in to use the OCADE model."],
  ["device_required", "Send the enrolled device id in the x-ocade-device-id header."],
  ["device_revoked", "This device is not enrolled for model access."],
  ["invalid_json", "The request body is not valid JSON."],
  ["invalid_request", "The request is not valid."],
  ["content_type_required", "Send the request as application/json."],
  ["request_too_large", "The request is too large."],
  ["not_found", "No such endpoint."],
  ["method_not_allowed", "Use POST."],
  ["allowance_exhausted", "The usage allowance for this session is used up."],
  ["customer_key_refused", "The provider refused your stored key. Check it in settings."],
  ["provider_quota", "The model provider's quota is used up. Try again later."],
  ["provider_unavailable", "The model is unavailable right now. Try again."],
  ["upstream_rejected", "The model provider rejected this request."],
  ["malformed_upstream", "The model provider returned an answer OCADE could not read."],
  ["blocked_by_provider", "The model provider blocked this request."],
  ["service_unavailable", "The service is unavailable right now. Try again."],
]);

interface Provider {
  readonly id: string;
  readonly slug: string;
  readonly wire_format: WireFormat;
  readonly base_url: string;
  readonly key_secret_name: string;
  readonly priority: number;
}

interface Candidate {
  readonly id: string;
  readonly model_id: string;
  readonly priority: number;
  readonly usage_limit_hundredths: number | null;
  readonly provider: Provider;
}

interface KeySlot {
  readonly label: string;
  readonly key: string;
}

type Route = { readonly kind: "company" } | { readonly kind: "customer"; readonly key: string };

type Gate<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly response: Response };

type Attempt =
  | { readonly kind: "transport" }
  | { readonly kind: "refused" }
  | { readonly kind: "oversized" }
  | { readonly kind: "http"; readonly status: number; readonly text: string };

function pass<T>(value: T): Gate<T> {
  return { ok: true, value };
}

function stop(status: number, code: string, detail?: string): { readonly ok: false; readonly response: Response } {
  return { ok: false, response: failure(status, code, detail) };
}

function failure(status: number, code: string, detail?: string): Response {
  const message = MESSAGES.get(code) ?? code;

  return Response.json(
    { error: { message: detail ? `${message} (${detail})` : message, type: "companion_error", code } },
    { status, headers: NO_STORE },
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWireFormat(value: unknown): value is WireFormat {
  return typeof value === "string" && (WIRE_FORMATS as readonly string[]).includes(value);
}

/**
 * The only hosts a company key may be sent to, per wire format. Hardcoded on purpose: the
 * registry is data that a bad row can change, so it cannot also decide where keys go. A new
 * provider is a reviewed change here. Matching is exact, so a port, userinfo or a path that
 * escapes the root is never a match.
 */
const UPSTREAM_BASES: Readonly<Record<WireFormat, readonly string[]>> = {
  openai_compatible: ["https://api.openai.com/v1"],
  google_gemini: ["https://generativelanguage.googleapis.com"],
  anthropic_messages: ["https://api.anthropic.com"],
};

/** A provider row is usable only with an allowlisted base for its wire format and a non-SUPABASE_ env prefix. */
function usableProvider(base: string, format: WireFormat, secretName: string): boolean {
  return UPSTREAM_BASES[format].includes(base.replace(/\/+$/, "")) && SECRET_PREFIX.test(secretName)
    && !secretName.startsWith("SUPABASE_");
}

function toCandidate(row: unknown): Candidate | null {
  if (!isRecord(row) || !isRecord(row.ai_providers)) {return null;}
  const p = row.ai_providers;

  if (
    typeof row.id !== "string" || typeof row.model_id !== "string" || typeof row.priority !== "number" ||
    typeof p.id !== "string" || typeof p.slug !== "string" || typeof p.base_url !== "string" ||
    typeof p.key_secret_name !== "string" || typeof p.priority !== "number" || !isWireFormat(p.wire_format) ||
    !usableProvider(p.base_url, p.wire_format, p.key_secret_name)
  ) {
    return null;
  }

  const limit = row.usage_limit_hundredths;

  return {
    id: row.id,
    model_id: row.model_id,
    priority: row.priority,
    usage_limit_hundredths: typeof limit === "number" ? limit : null,
    provider: {
      id: p.id,
      slug: p.slug,
      wire_format: p.wire_format,
      base_url: p.base_url,
      key_secret_name: p.key_secret_name,
      priority: p.priority,
    },
  };
}

/** Company keys: the env secrets named <prefix>_PRIMARY / _SECONDARY / _TERTIARY, only those that are set. */
function companySlots(env: CompanionEnvironment, provider: Provider): KeySlot[] {
  return SLOT_SUFFIXES
    .map((suffix) => ({ label: suffix.toLowerCase(), key: env.secret(`${provider.key_secret_name}_${suffix}`) }))
    .filter((slot) => slot.key.length > 0);
}

async function authenticate(request: Request, env: CompanionEnvironment): Promise<Gate<string>> {
  const token = /^Bearer\s+([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];

  if (!token) {return stop(401, "authentication_required");}

  const userId = await env.verifyToken(token);

  if (userId === null) {return stop(401, "authentication_required");}

  const deviceId = request.headers.get(DEVICE_HEADER) ?? "";

  if (!UUID.test(deviceId) || !UUID.test(userId)) {return stop(400, "device_required");}

  const rows = await env.serviceGet(
    `jarvis_devices?select=id&id=eq.${deviceId}&user_id=eq.${userId}&revoked_at=is.null&limit=1`,
  );

  return Array.isArray(rows) && rows.length === 1 ? pass(userId) : stop(403, "device_revoked");
}

async function readChatRequest(request: Request): Promise<Gate<ChatRequest>> {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return stop(415, "content_type_required");
  }

  const declared = Number(request.headers.get("content-length"));

  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {return stop(413, "request_too_large");}

  const text = await request.text();

  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {return stop(413, "request_too_large");}

  let raw: unknown;

  try {
    raw = JSON.parse(text);
  } catch {
    return stop(400, "invalid_json");
  }

  const parsed = parseChatRequest(raw);

  return parsed.ok ? pass(parsed.value) : stop(400, "invalid_request", parsed.error.detail);
}

/** The customer's stored Gemini key, read through the existing Vault RPC. A failed read throws, so the request ends with 503 and never reaches a company key. */
async function customerKey(env: CompanionEnvironment, userId: string): Promise<string | null> {
  const key: unknown = await env.serviceRpc("ocade_read_provider_key", { p_user_id: userId });

  if (key === null || typeof key === "string") {return key;}

  throw new Error("Credential selection unavailable");
}

async function registryCandidates(env: CompanionEnvironment): Promise<Candidate[]> {
  const rows = await env.serviceGet(
    "ai_models?select=id,model_id,priority,usage_limit_hundredths,ai_providers!inner(id,slug,wire_format,base_url,key_secret_name,priority)" +
      "&status=eq.active&enabled=eq.true&ai_providers.enabled=eq.true",
  );

  if (!Array.isArray(rows)) {throw new Error("Registry unavailable");}

  return rows
    .map(toCandidate)
    .filter((candidate): candidate is Candidate => candidate !== null)
    .sort((a, b) => b.priority - a.priority || b.provider.priority - a.provider.priority);
}

async function isUnlimited(env: CompanionEnvironment, userId: string): Promise<boolean> {
  const rows = await env.serviceRpc("ocade_account_unlimited", { target_user: userId });

  return Array.isArray(rows) && rows.length > 0;
}

/** Session-window usage, including reservations held for in-flight permits, against a model's cap. */
async function withinAllowance(env: CompanionEnvironment, userId: string, limit: number): Promise<boolean> {
  const rows = await env.serviceRpc("ocade_read_commercial_usage", { p_user_id: userId, p_surface: "chat" });

  const session = Array.isArray(rows) ? rows.find((row) => isRecord(row) && row.window_kind === "session") : undefined;

  if (!isRecord(session) || typeof session.used_hundredths !== "number" || typeof session.reserved_hundredths !== "number") {
    throw new Error("Usage unavailable");
  }

  return session.used_hundredths + session.reserved_hundredths < limit;
}

/**
 * The one place a request leaves for a provider. A BYOK key may only reach the Google origin
 * exactly: no other host, no port, and the key is never sent to a refused target.
 */
function targetAllowed(route: Route, candidate: Candidate, target: URL): boolean {
  if (route.kind === "company") {return true;}

  return candidate.provider.wire_format === "google_gemini" && target.origin === GOOGLE_ORIGIN
    && target.pathname.startsWith(GEMINI_MODEL_PATH) && target.search === "" && target.hash === "";
}

async function send(env: CompanionEnvironment, route: Route, candidate: Candidate, call: UpstreamCall): Promise<Attempt> {
  let target: URL;

  try {
    target = new URL(`${candidate.provider.base_url.replace(/\/+$/, "")}${call.path}`);
  } catch {
    return { kind: "refused" };
  }

  if (!targetAllowed(route, candidate, target)) {return { kind: "refused" };}

  try {
    const response = await env.upstream(target.href, {
      method: "POST",
      headers: { ...call.headers, "Content-Type": "application/json" },
      body: JSON.stringify(call.body),
      redirect: "error",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    const text = await readCapped(response, MAX_UPSTREAM_BYTES);

    return text === null ? { kind: "oversized" } : { kind: "http", status: response.status, text };
  } catch {
    return { kind: "transport" };
  }
}

/** Streams the body and stops at the cap. The declared length is not trusted: a provider can send more than it says. */
async function readCapped(response: Response, max: number): Promise<string | null> {
  if (!response.body) {return "";}

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {break;}
    total += value.byteLength;

    if (total > max) {
      await reader.cancel();

      return null;
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(bytes);
}

function answer(env: CompanionEnvironment, candidate: Candidate, route: Route, slot: KeySlot, text: string): Response {
  let raw: unknown;

  try {
    raw = JSON.parse(text);
  } catch {
    return failure(502, "malformed_upstream", "not_json");
  }

  const parsed = parseUpstreamResponse(candidate.provider.wire_format, raw, candidate.model_id);

  if (!parsed.ok) {
    env.log({ outcome: parsed.error.kind, route: route.kind, provider: candidate.provider.slug, slot: slot.label });

    return parsed.error.kind === "blocked_by_provider"
      ? failure(422, "blocked_by_provider", parsed.error.detail)
      : failure(502, "malformed_upstream", parsed.error.detail);
  }

  env.log({ outcome: "ok", route: route.kind, provider: candidate.provider.slug, slot: slot.label });

  return Response.json(parsed.value, { headers: NO_STORE });
}

async function forward(
  env: CompanionEnvironment,
  chat: ChatRequest,
  userId: string,
  candidates: readonly Candidate[],
  route: Route,
): Promise<Response> {
  const exhausted = new Set<string>();
  let attempted = false;
  let allowanceBlocked = false;
  let quotaSeen = false;
  const unlimited = route.kind === "company" && candidates.some((c) => c.usage_limit_hundredths !== null)
    ? await isUnlimited(env, userId)
    : true;

  for (const candidate of candidates) {
    if (exhausted.has(candidate.provider.id)) {continue;}

    if (route.kind === "company" && !unlimited && candidate.usage_limit_hundredths !== null
      && !(await withinAllowance(env, userId, candidate.usage_limit_hundredths))) {
      allowanceBlocked = true;
      continue;
    }

    const slots = route.kind === "customer" ? [{ label: "customer", key: route.key }] : companySlots(env, candidate.provider);

    for (const slot of slots) {
      attempted = true;
      const call = buildUpstreamCall(candidate.provider.wire_format, chat, candidate.model_id, slot.key);
      const result = await send(env, route, candidate, call);

      if (result.kind === "refused") {
        env.log({ outcome: "target_refused", route: route.kind, provider: candidate.provider.slug, slot: slot.label });
        break;
      }

      if (result.kind === "transport") {
        env.log({ outcome: "transport", route: route.kind, provider: candidate.provider.slug, slot: slot.label });
        break;
      }

      if (result.kind === "oversized") {
        env.log({ outcome: "oversized", route: route.kind, provider: candidate.provider.slug, slot: slot.label });

        return failure(502, "malformed_upstream", "body_too_large");
      }

      const decision = upstreamDecision(result.status, providerErrorReason(candidate.provider.wire_format, result.text));

      if (decision.action === "success") {return answer(env, candidate, route, slot, result.text);}

      env.log({ outcome: decision.reason, route: route.kind, provider: candidate.provider.slug, slot: slot.label, status: result.status });
      quotaSeen ||= decision.reason === "quota";

      if (decision.action === "next-slot") {
        if (route.kind === "customer") {return failure(401, "customer_key_refused");}
        continue;
      }

      if (decision.action === "reject") {return failure(502, "upstream_rejected");}
      break;
    }

    // Every model of a provider shares that provider's keys, so one pass over them is enough.
    exhausted.add(candidate.provider.id);
  }

  if (allowanceBlocked && !attempted) {return failure(402, "allowance_exhausted");}
  if (quotaSeen) {return failure(429, "provider_quota");}

  return failure(503, "provider_unavailable");
}

async function handle(request: Request, env: CompanionEnvironment): Promise<Response> {
  if (!new URL(request.url).pathname.endsWith(COMPANION_PATH)) {return failure(404, "not_found");}

  if (request.method !== "POST") {return failure(405, "method_not_allowed");}

  const who = await authenticate(request, env);

  if (!who.ok) {return who.response;}

  const chat = await readChatRequest(request);

  if (!chat.ok) {return chat.response;}

  const key = await customerKey(env, who.value);
  const route: Route = key === null ? { kind: "company" } : { kind: "customer", key };

  return forward(env, chat.value, who.value, await registryCandidates(env), route);
}

/** The whole companion endpoint. Any unexpected throw ends as a JSON 503 before any company key is chosen. */
export async function handleCompanion(request: Request, env: CompanionEnvironment): Promise<Response> {
  try {
    return await handle(request, env);
  } catch {
    // A failed lookup, RPC or usage read ends here, before any upstream call and before any company key is chosen.
    env.log({ outcome: "service_unavailable" });

    return failure(503, "service_unavailable");
  }
}
