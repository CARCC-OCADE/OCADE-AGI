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

import { isRecord, parseChatRequest, WIRE_FORMATS, type ChatRequest, type WireFormat } from "../_shared/adapters.ts";
import { createServiceClient, type Fetch, type EnvGetter, type ServiceClient } from "../_shared/service.ts";
import { createRouting, type Candidate, type Provider } from "./routing.ts";
import { failure, NO_STORE } from "./responses.ts";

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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SECRET_PREFIX = /^[A-Z][A-Z0-9_]{2,60}$/;

type Gate<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly response: Response };

function pass<T>(value: T): Gate<T> {
  return { ok: true, value };
}

function stop(status: number, code: string, detail?: string): { readonly ok: false; readonly response: Response } {
  return { ok: false, response: failure(status, code, detail) };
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

export function createCompanionHandler(deps: CompanionDeps): (request: Request) => Promise<Response> {
  const service: ServiceClient = createServiceClient(deps.supabaseUrl, deps.serviceKey, deps.fetch);
  const routing = createRouting({ service, fetch: deps.fetch, env: deps.env, log });

  /** Enumerated fields only. Never a prompt, a key, an upstream body or a user id. */
  function log(fields: Record<string, string | number>): void {
    deps.log(`ocade.companion ${JSON.stringify(fields)}`);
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
    const keys = await routing.customerKeys(who.value, candidates);

    return routing.forward(chat.value, who.value, candidates, keys);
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
