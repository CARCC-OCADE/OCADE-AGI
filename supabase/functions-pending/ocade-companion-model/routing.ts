/**
 * Routing for one chat request: which provider key serves it, in what order, and how a
 * managed use is granted, charged on success and refunded otherwise.
 *
 * Per provider, in priority order:
 *   - A customer key (BYOK) is isolated. The request uses that key alone. A refused key is
 *     marked invalid and answers 401 BYOK_KEY_REJECTED. An invalid key answers the same without
 *     any provider call. A quota, outage or transport failure answers 429 BYOK_PROVIDER_QUOTA or
 *     503 BYOK_PROVIDER_UNAVAILABLE. Every one of these ends the request. No managed key is spent
 *     on it, on this provider or on another.
 *   - With no customer key, the provider's managed (company) slots serve it, metered by the
 *     allowance. Managed failover follows ocade-intelligence: a key the provider refuses moves to
 *     the next slot, provider or transport failure moves to the next provider, and 429 is project
 *     quota, so keys are never rotated to get past it.
 *
 * A customer key is only ever sent to the provider it was saved for.
 */
import {
  buildUpstreamCall,
  isRecord,
  parseUpstreamResponse,
  providerErrorReason,
  upstreamDecision,
  type ChatRequest,
  type UpstreamCall,
  type WireFormat,
} from "../_shared/adapters.ts";
import type { EnvGetter, Fetch, ServiceClient } from "../_shared/service.ts";
import { failure, NO_STORE } from "./responses.ts";

export interface RoutingDeps {
  readonly service: ServiceClient;
  readonly fetch: Fetch;
  readonly env: EnvGetter;
  /** Enumerated fields only. */
  readonly log: (fields: Record<string, string | number>) => void;
}

export interface Provider {
  readonly id: string;
  readonly slug: string;
  readonly wire_format: WireFormat;
  readonly base_url: string;
  readonly key_secret_name: string;
  readonly priority: number;
}

export interface Candidate {
  readonly id: string;
  readonly model_id: string;
  readonly priority: number;
  readonly provider: Provider;
}

/** A user's customer key for one provider: live (the key is here) or invalid (refused before). */
export type CustomerKey = { readonly kind: "live"; readonly key: string } | { readonly kind: "invalid" };

const UPSTREAM_TIMEOUT_MS = 25_000;
const SLOT_SUFFIXES = ["PRIMARY", "SECONDARY", "TERTIARY"] as const;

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

/** A managed (company) slot spends a company key, so it is metered. */
interface KeySlot extends KeyMaterial {
  readonly managed: boolean;
}

type Attempt = { readonly kind: "transport" } | { readonly kind: "http"; readonly status: number; readonly text: string };

/** The result of one provider's attempt: served (200 answer), a terminal failure, or the next step. */
type CandidateOutcome =
  | { readonly kind: "served"; readonly response: Response }
  | { readonly kind: "terminal"; readonly response: Response }
  | { readonly kind: "allowance" }
  | { readonly kind: "provider" };

type SlotResult =
  | { readonly kind: "success"; readonly text: string }
  | { readonly kind: "next-slot" }
  | { readonly kind: "next-provider"; readonly quota: boolean }
  | { readonly kind: "reject" };

export interface Scope {
  readonly exhausted: Set<string>;
  allowanceBlocked: boolean;
  quotaSeen: boolean;
  /** The account's unlimited flag, read at most once per request. */
  unlimited: Promise<boolean> | null;
}

/** Company keys: the env secrets named <prefix>_PRIMARY / _SECONDARY / _TERTIARY, only those that are set. */
function companySlots(env: EnvGetter, provider: Provider): KeyMaterial[] {
  return SLOT_SUFFIXES
    .map((suffix) => ({ label: suffix.toLowerCase(), key: env(`${provider.key_secret_name}_${suffix}`) ?? "" }))
    .filter((slot) => slot.key.length > 0);
}

function routeOf(slot: KeySlot): string {
  return slot.managed ? "company" : "customer";
}

export function createRouting(deps: RoutingDeps): {
  readonly customerKeys: (userId: string, candidates: readonly Candidate[]) => Promise<Map<string, CustomerKey>>;
  readonly forward: (
    chat: ChatRequest,
    userId: string,
    candidates: readonly Candidate[],
    keys: ReadonlyMap<string, CustomerKey>,
  ) => Promise<Response>;
} {
  const service = deps.service;
  const log = deps.log;

  /**
   * Customer keys for every provider the request could use, read before any upstream call.
   * A failed read throws, so the request ends with 503 and nothing upstream is called.
   */
  async function customerKeys(userId: string, candidates: readonly Candidate[]): Promise<Map<string, CustomerKey>> {
    const providerIds = [...new Set(candidates.map((candidate) => candidate.provider.id))];
    const reads = await Promise.all(providerIds.map(async (providerId): Promise<readonly [string, CustomerKey] | null> => {
      const rows: unknown = await service.rpc("ocade_read_registry_provider_key", { p_user_id: userId, p_provider_id: providerId });

      if (!Array.isArray(rows)) {throw new Error("Credential selection unavailable");}
      if (rows.length === 0) {return null;}

      const row = rows[0];

      if (!isRecord(row)) {throw new Error("Credential selection unavailable");}
      if (row.key_status === "invalid") {return [providerId, { kind: "invalid" }] as const;}

      const live = (row.key_status === "pending" || row.key_status === "active") &&
        typeof row.api_key === "string" && row.api_key.length > 0;

      if (!live) {throw new Error("Credential selection unavailable");}

      return [providerId, { kind: "live", key: row.api_key as string }] as const;
    }));

    return new Map(reads.filter((entry): entry is readonly [string, CustomerKey] => entry !== null));
  }

  /** The account's unlimited flag, read once per request, when the first managed permit is needed. */
  function accountUnlimited(userId: string, scope: Scope): Promise<boolean> {
    scope.unlimited ??= service.rpc("ocade_account_unlimited", { target_user: userId }).then(
      (rows) => Array.isArray(rows) && rows.length > 0,
    );

    return scope.unlimited;
  }

  /** One permit per managed candidate: the check and the charge happen in one statement on the service side. */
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

  /** The user's own provider answered with something unusable: an outage for that key, per the contract. */
  function customerAnswer(candidate: Candidate, slot: KeySlot, text: string): Response {
    const response = answer(candidate, slot, text);

    return response.status === 502 ? failure(503, "BYOK_PROVIDER_UNAVAILABLE") : response;
  }

  async function attemptSlot(candidate: Candidate, slot: KeySlot, chat: ChatRequest, scope: Scope): Promise<SlotResult> {
    const call = buildUpstreamCall(candidate.provider.wire_format, chat, candidate.model_id, slot.key);
    const result = await send(candidate, call);

    if (result.kind === "transport") {
      log({ outcome: "transport", route: routeOf(slot), provider: candidate.provider.slug, slot: slot.label });

      return { kind: "next-provider", quota: false };
    }

    const decision = upstreamDecision(result.status, providerErrorReason(candidate.provider.wire_format, result.text));

    if (decision.action === "success") {return { kind: "success", text: result.text };}

    log({ outcome: decision.reason, route: routeOf(slot), provider: candidate.provider.slug, slot: slot.label, status: result.status });

    const quota = decision.reason === "quota";

    scope.quotaSeen ||= quota;

    if (decision.action === "next-slot") {return { kind: "next-slot" };}

    return decision.action === "reject" ? { kind: "reject" } : { kind: "next-provider", quota };
  }

  /** A customer key: that key alone. Every outcome other than a 200 ends the request here. */
  async function runCustomer(chat: ChatRequest, userId: string, candidate: Candidate, key: string, scope: Scope): Promise<CandidateOutcome> {
    const slot: KeySlot = { label: "customer", key, managed: false };
    const result = await attemptSlot(candidate, slot, chat, scope);

    if (result.kind === "success") {
      const response = customerAnswer(candidate, slot, result.text);

      return response.ok ? { kind: "served", response } : { kind: "terminal", response };
    }

    if (result.kind === "next-slot") {
      // The mark is written before the answer, so a failed write ends the request with 503 instead.
      await service.rpc("ocade_mark_registry_provider_key_invalid", { p_user_id: userId, p_provider_id: candidate.provider.id });

      return { kind: "terminal", response: failure(401, "BYOK_KEY_REJECTED") };
    }

    if (result.kind === "reject") {return { kind: "terminal", response: failure(502, "upstream_rejected") };}

    return {
      kind: "terminal",
      response: result.quota ? failure(429, "BYOK_PROVIDER_QUOTA") : failure(503, "BYOK_PROVIDER_UNAVAILABLE"),
    };
  }

  /** The provider's managed slots, in order, under one permit. A refused key moves to the next slot. */
  async function runManaged(
    chat: ChatRequest,
    userId: string,
    candidate: Candidate,
    scope: Scope,
    held: HeldPermit,
  ): Promise<CandidateOutcome> {
    for (const material of companySlots(deps.env, candidate.provider)) {
      const slot: KeySlot = { ...material, managed: true };

      if (held.permit === null) {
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
    }

    return { kind: "provider" };
  }

  async function attemptCandidate(
    chat: ChatRequest,
    userId: string,
    candidate: Candidate,
    customer: CustomerKey | undefined,
    scope: Scope,
  ): Promise<CandidateOutcome> {
    if (customer?.kind === "invalid") {return { kind: "terminal", response: failure(401, "BYOK_KEY_REJECTED") };}
    if (customer?.kind === "live") {return runCustomer(chat, userId, candidate, customer.key, scope);}

    const held: HeldPermit = { permit: null };
    let outcome: CandidateOutcome = { kind: "provider" };

    try {
      outcome = await runManaged(chat, userId, candidate, scope, held);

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
    keys: ReadonlyMap<string, CustomerKey>,
  ): Promise<Response> {
    const scope: Scope = { exhausted: new Set<string>(), allowanceBlocked: false, quotaSeen: false, unlimited: null };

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
    if (scope.quotaSeen) {return failure(429, "provider_quota");}

    return failure(503, "provider_unavailable");
  }

  return { customerKeys, forward };
}
