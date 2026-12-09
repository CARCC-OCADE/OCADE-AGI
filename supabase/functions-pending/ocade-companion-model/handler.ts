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
 * This module has no Deno globals and no npm imports. index.ts supplies the environment, the
 * Auth check and fetch, so the same handler runs under the Node harness in tests.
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
import { createServiceClient, type EnvGetter, type Fetch, type ServiceClient } from "../_shared/service.ts";

export interface CompanionDeps {
  readonly supabaseUrl: string;
  readonly serviceKey: string;
  readonly env: EnvGetter;
  readonly fetch: Fetch;
  readonly verifyToken: (token: string) => Promise<string | null>;
  readonly log: (line: string) => void;
}

const COMPANION_PATH = "/v1/chat/completions";
const MODELS_PATH = "/v1/models";
const DEVICE_HEADER = "x-ocade-device-id";
const MAX_BODY_BYTES = 256 * 1024;
const UPSTREAM_TIMEOUT_MS = 25_000;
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
  ["method_not_allowed", "Use the method this endpoint documents."],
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
  readonly provider: Provider;
}

/** One request is one use. The ledger counts hundredths of a use. */
const USE_COST_HUNDREDTHS = 100;

/** A granted permit: the window the charge went to, so a refund can find the same row. */
interface Permit {
  readonly modelId: string;
  readonly windowStart: string;
}

interface HeldPermit {
  permit: Permit | null;
}

interface KeyMaterial {
  readonly label: string;
  readonly key: string;
}

/** A managed (company) slot spends a company key, so it is metered. A customer slot never is. */
interface KeySlot extends KeyMaterial {
  readonly managed: boolean;
}

type Gate<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly response: Response };

type Attempt = { readonly kind: "transport" } | { readonly kind: "http"; readonly status: number; readonly text: string };

/** The result of one provider's slots: served (200 answer), a terminal failure, or the next step. */
type CandidateOutcome =
  | { readonly kind: "served"; readonly response: Response }
  | { readonly kind: "terminal"; readonly response: Response }
  | { readonly kind: "allowance" }
  | { readonly kind: "provider" };

type SlotResult =
  | { readonly kind: "success"; readonly text: string }
  | { readonly kind: "next-slot" }
  | { readonly kind: "next-provider" }
  | { readonly kind: "reject" };

interface Scope {
  readonly exhausted: Set<string>;
  allowanceBlocked: boolean;
  customerRefused: boolean;
  quotaSeen: boolean;
  /** The account's unlimited flag, read at most once per request. */
  unlimited: Promise<boolean> | null;
}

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

/** Only an https base and a non-SUPABASE_ env prefix are usable. The service key is never a provider key. */
function usableProvider(base: string, secretName: string): boolean {
  return /^https:\/\//.test(base) && SECRET_PREFIX.test(secretName) && !secretName.startsWith("SUPABASE_");
}

function toCandidate(row: unknown): Candidate | null {
  if (!isRecord(row) || !isRecord(row.ai_providers)) {return null;}
  const p = row.ai_providers;

  if (
    typeof row.id !== "string" || typeof row.model_id !== "string" || typeof row.priority !== "number" ||
    typeof p.id !== "string" || typeof p.slug !== "string" || typeof p.base_url !== "string" ||
    typeof p.key_secret_name !== "string" || typeof p.priority !== "number" || !isWireFormat(p.wire_format) ||
    !usableProvider(p.base_url, p.key_secret_name)
  ) {
    return null;
  }

  return {
    id: row.id,
    model_id: row.model_id,
    priority: row.priority,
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
function companySlots(env: EnvGetter, provider: Provider): KeyMaterial[] {
  return SLOT_SUFFIXES
    .map((suffix) => ({ label: suffix.toLowerCase(), key: env(`${provider.key_secret_name}_${suffix}`) ?? "" }))
    .filter((slot) => slot.key.length > 0);
}

export function createCompanionHandler(deps: CompanionDeps): (request: Request) => Promise<Response> {
  const service: ServiceClient = createServiceClient(deps.supabaseUrl, deps.serviceKey, deps.fetch);

  /** Enumerated fields only. Never a prompt, a key, an upstream body or a user id. */
  function log(fields: Record<string, string | number>): void {
    deps.log(`ocade.companion ${JSON.stringify(fields)}`);
  }

  function routeOf(slot: KeySlot): string {
    return slot.managed ? "company" : "customer";
  }

  async function authenticate(request: Request): Promise<Gate<string>> {
    const token = /^Bearer\s+([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];

    if (!token) {return stop(401, "authentication_required");}

    const userId = await deps.verifyToken(token);

    if (userId === null) {return stop(401, "authentication_required");}

    const deviceId = request.headers.get(DEVICE_HEADER) ?? "";

    if (!UUID.test(deviceId) || !UUID.test(userId)) {return stop(400, "device_required");}

    const rows = await service.get(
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

  /**
   * Customer keys (BYOK) for every provider the request could use, read before any upstream call.
   * A failed read throws, so the request ends with 503 and no company key is spent on it.
   */
  async function customerKeys(userId: string, candidates: readonly Candidate[]): Promise<Map<string, string>> {
    const providerIds = [...new Set(candidates.map((candidate) => candidate.provider.id))];
    const reads = await Promise.all(providerIds.map(async (providerId) => {
      const key: unknown = await service.rpc("ocade_read_registry_provider_key", { p_user_id: userId, p_provider_id: providerId });

      if (key === null) {return null;}
      if (typeof key !== "string" || key.length === 0) {throw new Error("Credential selection unavailable");}

      return [providerId, key] as const;
    }));

    return new Map(reads.filter((entry): entry is readonly [string, string] => entry !== null));
  }

  async function registryCandidates(): Promise<Candidate[]> {
    const rows = await service.get(
      "ai_models?select=id,model_id,priority,ai_providers!inner(id,slug,wire_format,base_url,key_secret_name,priority)" +
        "&status=eq.active&enabled=eq.true&ai_providers.enabled=eq.true",
    );

    if (!Array.isArray(rows)) {throw new Error("Registry unavailable");}

    return rows
      .map(toCandidate)
      .filter((candidate): candidate is Candidate => candidate !== null)
      .sort((a, b) => b.priority - a.priority || b.provider.priority - a.provider.priority);
  }

  async function isUnlimited(userId: string): Promise<boolean> {
    const rows = await service.rpc("ocade_account_unlimited", { target_user: userId });

    return Array.isArray(rows) && rows.length > 0;
  }

  /** The account's unlimited flag, read once per request, when the first managed permit is needed. */
  function accountUnlimited(userId: string, scope: Scope): Promise<boolean> {
    scope.unlimited ??= isUnlimited(userId);

    return scope.unlimited;
  }

  /** One permit per candidate: the check and the charge happen in one statement on the service side. */
  async function grantPermit(userId: string, candidate: Candidate, scope: Scope): Promise<Permit | null> {
    const enforce = !(await accountUnlimited(userId, scope));
    const rows = await service.rpc("ocade_registry_grant_permit", {
      p_user_id: userId,
      p_model_id: candidate.id,
      p_enforce: enforce,
      p_cost_hundredths: USE_COST_HUNDREDTHS,
    });
    const row = Array.isArray(rows) ? rows[0] : undefined;

    if (!isRecord(row) || typeof row.is_granted !== "boolean" || typeof row.granted_window_start !== "string") {
      throw new Error("Usage unavailable");
    }

    return row.is_granted ? { modelId: candidate.id, windowStart: row.granted_window_start } : null;
  }

  async function refundPermit(userId: string, permit: Permit): Promise<void> {
    await service.rpc("ocade_registry_refund_permit", {
      p_user_id: userId,
      p_model_id: permit.modelId,
      p_window_start: permit.windowStart,
      p_cost_hundredths: USE_COST_HUNDREDTHS,
    });
  }

  async function send(candidate: Candidate, call: UpstreamCall): Promise<Attempt> {
    try {
      const response = await deps.fetch(`${candidate.provider.base_url.replace(/\/+$/, "")}${call.path}`, {
        method: "POST",
        headers: { ...call.headers, "Content-Type": "application/json" },
        body: JSON.stringify(call.body),
        redirect: "error",
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });

      return { kind: "http", status: response.status, text: await response.text() };
    } catch {
      return { kind: "transport" };
    }
  }

  function answer(candidate: Candidate, slot: KeySlot, text: string): Response {
    let raw: unknown;

    try {
      raw = JSON.parse(text);
    } catch {
      return failure(502, "malformed_upstream", "not_json");
    }

    const parsed = parseUpstreamResponse(candidate.provider.wire_format, raw, candidate.model_id);

    if (!parsed.ok) {
      log({ outcome: parsed.error.kind, route: routeOf(slot), provider: candidate.provider.slug, slot: slot.label });

      return parsed.error.kind === "blocked_by_provider"
        ? failure(422, "blocked_by_provider", parsed.error.detail)
        : failure(502, "malformed_upstream", parsed.error.detail);
    }

    log({ outcome: "ok", route: routeOf(slot), provider: candidate.provider.slug, slot: slot.label });

    return Response.json(parsed.value, { headers: NO_STORE });
  }

  async function attemptSlot(candidate: Candidate, slot: KeySlot, chat: ChatRequest, scope: Scope): Promise<SlotResult> {
    const call = buildUpstreamCall(candidate.provider.wire_format, chat, candidate.model_id, slot.key);
    const result = await send(candidate, call);

    if (result.kind === "transport") {
      log({ outcome: "transport", route: routeOf(slot), provider: candidate.provider.slug, slot: slot.label });

      return { kind: "next-provider" };
    }

    const decision = upstreamDecision(result.status, providerErrorReason(candidate.provider.wire_format, result.text));

    if (decision.action === "success") {return { kind: "success", text: result.text };}

    log({ outcome: decision.reason, route: routeOf(slot), provider: candidate.provider.slug, slot: slot.label, status: result.status });
    scope.quotaSeen ||= decision.reason === "quota";

    if (decision.action === "next-slot") {return { kind: "next-slot" };}

    return decision.action === "reject" ? { kind: "reject" } : { kind: "next-provider" };
  }

  /** Customer slot first, then the provider's managed slots. A refused customer key falls back to managed. */
  async function runSlots(
    chat: ChatRequest,
    userId: string,
    candidate: Candidate,
    slots: readonly KeySlot[],
    scope: Scope,
    held: HeldPermit,
  ): Promise<CandidateOutcome> {
    for (const slot of slots) {
      if (slot.managed && held.permit === null) {
        held.permit = await grantPermit(userId, candidate, scope);
        if (held.permit === null) {return { kind: "allowance" };}
      }

      const result = await attemptSlot(candidate, slot, chat, scope);

      if (result.kind === "success") {
        const response = answer(candidate, slot, result.text);

        return response.ok ? { kind: "served", response } : { kind: "terminal", response };
      }
      if (result.kind === "reject") {return { kind: "terminal", response: failure(502, "upstream_rejected") };}
      if (result.kind === "next-provider") {return { kind: "provider" };}
      if (!slot.managed) {scope.customerRefused = true;}
    }

    return { kind: "provider" };
  }

  /** The slots of one candidate's provider, in order: customer key, then managed slots. */
  function slotsFor(candidate: Candidate, customerKey: string | undefined): KeySlot[] {
    return [
      ...(customerKey === undefined ? [] : [{ label: "customer", key: customerKey, managed: false }]),
      ...companySlots(deps.env, candidate.provider).map((slot) => ({ ...slot, managed: true })),
    ];
  }

  async function attemptCandidate(
    chat: ChatRequest,
    userId: string,
    candidate: Candidate,
    customerKey: string | undefined,
    scope: Scope,
  ): Promise<CandidateOutcome> {
    const held: HeldPermit = { permit: null };
    let outcome: CandidateOutcome = { kind: "provider" };

    try {
      outcome = await runSlots(chat, userId, candidate, slotsFor(candidate, customerKey), scope, held);

      return outcome;
    } finally {
      // Only a 200 keeps its charge. Any other outcome, or an exception, gives the use back.
      if (held.permit !== null && outcome.kind !== "served") {await refundPermit(userId, held.permit);}
    }
  }

  async function forward(
    chat: ChatRequest,
    userId: string,
    candidates: readonly Candidate[],
    keys: ReadonlyMap<string, string>,
  ): Promise<Response> {
    const scope: Scope = {
      exhausted: new Set<string>(),
      allowanceBlocked: false,
      customerRefused: false,
      quotaSeen: false,
      unlimited: null,
    };

    for (const candidate of candidates) {
      if (scope.exhausted.has(candidate.provider.id)) {continue;}

      const outcome = await attemptCandidate(chat, userId, candidate, keys.get(candidate.provider.id), scope);

      if (outcome.kind === "served" || outcome.kind === "terminal") {return outcome.response;}
      if (outcome.kind === "allowance") {
        scope.allowanceBlocked = true;
        continue;
      }

      // Every model of a provider shares that provider's keys, so one pass over them is enough.
      scope.exhausted.add(candidate.provider.id);
    }

    if (scope.allowanceBlocked) {return failure(402, "allowance_exhausted");}
    if (scope.customerRefused) {return failure(401, "customer_key_refused");}
    if (scope.quotaSeen) {return failure(429, "provider_quota");}

    return failure(503, "provider_unavailable");
  }

  async function listModels(request: Request): Promise<Response> {
    if (request.method !== "GET") {return failure(405, "method_not_allowed");}

    const who = await authenticate(request);

    if (!who.ok) {return who.response;}

    const ids = [...new Set((await registryCandidates()).map((candidate) => candidate.model_id))];

    return Response.json(
      { object: "list", data: ids.map((id) => ({ id, object: "model", created: 0, owned_by: "ocade" })) },
      { headers: NO_STORE },
    );
  }

  async function handle(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;

    if (path.endsWith(MODELS_PATH)) {return listModels(request);}
    if (!path.endsWith(COMPANION_PATH)) {return failure(404, "not_found");}
    if (request.method !== "POST") {return failure(405, "method_not_allowed");}

    const who = await authenticate(request);

    if (!who.ok) {return who.response;}

    const chat = await readChatRequest(request);

    if (!chat.ok) {return chat.response;}

    const candidates = await registryCandidates();
    const keys = await customerKeys(who.value, candidates);

    return forward(chat.value, who.value, candidates, keys);
  }

  return async (request) => {
    try {
      return await handle(request);
    } catch {
      // A failed lookup, RPC or usage read ends here, before any upstream call and before any company key is chosen.
      log({ outcome: "service_unavailable" });

      return failure(503, "service_unavailable");
    }
  };
}
