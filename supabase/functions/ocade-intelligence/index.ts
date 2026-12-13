import { createClient } from "npm:@supabase/supabase-js@2.110.7";

import { handleOnlineIntelligence } from "./edge-handler.ts";
import {
  PROVIDER_KEY_ENVIRONMENT,
  type ProviderKeySlot,
  resolveOnlineModels,
} from "./online-models.ts";
import { ProviderCredentials } from "./provider-credentials.ts";
import { serviceRpc } from "./service-rpc.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";

function namedPlatformKey(pluralName: string): string {
  const encoded = Deno.env.get(pluralName);

  if (!encoded) {return "";}

  try {
    const values = JSON.parse(encoded) as Record<string, unknown>;

    return typeof values.default === "string" ? values.default : "";
  } catch {
    return "";
  }
}

// Hosted projects expose the plural JSON variables for the current key model;
// local/legacy projects expose the JWT-based singular variables. Supporting
// both here keeps the function portable without ever putting either key in a
// browser bundle or source-controlled fallback.
const SUPABASE_PUBLISHABLE_KEY =
  namedPlatformKey("SUPABASE_PUBLISHABLE_KEYS") ||
  Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ||
  Deno.env.get("SUPABASE_ANON_KEY") ||
  "";

const SUPABASE_SERVICE_ROLE_KEY =
  namedPlatformKey("SUPABASE_SECRET_KEYS") ||
  Deno.env.get("SUPABASE_SECRET_KEY") ||
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
  "";

/*
 * EXACTLY THREE KEY SLOTS, AND ONLY THE ONES THAT ARE SET.
 *
 * `docs/TRD.md` names all three and makes the second and third OPTIONAL, so the
 * list is built from what the deployment actually holds: a project with one key
 * must not have failover invented for it, and a project with three must not
 * have the third ignored. The keys stay in this module and never travel — the
 * handler is told WHICH SLOT to use and nothing more, so the policy lives in
 * one tested place and the secrets live in none of it.
 *
 * THREE NAMES, AND NO FOURTH. `PLAN.md` Phase 6 says "exactly three Supabase
 * Edge Function secrets", so the unprefixed `GEMINI_API_KEY` alias an earlier
 * deployment set is no longer read. A fourth accepted name is a fourth place a
 * key can be set, and the one nobody rotates.
 */
const PROVIDER_KEYS: Record<ProviderKeySlot, string> = {
  primary: Deno.env.get(PROVIDER_KEY_ENVIRONMENT.primary) ?? "",
  secondary: Deno.env.get(PROVIDER_KEY_ENVIRONMENT.secondary) ?? "",
  tertiary: Deno.env.get(PROVIDER_KEY_ENVIRONMENT.tertiary) ?? "",
};

/** The UTC day a provider's daily quota is counted against. */
const utcDay = (): string => new Date().toISOString().slice(0, 10);

const allowedOrigins = new Set(
  (Deno.env.get("OCADE_ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
);

Deno.serve((request) => {
  const credentials = new ProviderCredentials(PROVIDER_KEYS);

  return handleOnlineIntelligence(request, {
    allowedOrigins,
    get providerReady() {
      return Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY && SUPABASE_SERVICE_ROLE_KEY && credentials.ready);
    },
    get providerSlots() { return credentials.slots; },
    /*
     * One structured health line per request -- PLAN.md Phase 16.
     *
     * `console.log` is the Edge Function's log, which is where an operator
     * already looks and which Supabase already retains; adding a logging
     * service here would be a second place to leak from for no extra answer.
     * The record is built by `operation-health.ts` and carries enumerated
     * values only: no prompt, no key, no user id, no message. `ocade.health`
     * is the prefix to query on.
     */
    observe: (record) => console.log("ocade.health", JSON.stringify(record)),
    /*
     * The routable catalogue, read at request time so an owner edit needs no
     * redeploy. A missing or unreachable registry is the pinned model, never an
     * outage; a rejected document is logged by count only.
     */
    async models() {
      let raw: unknown = null;

      try {
        const response = await serviceRpc(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "ocade_read_model_registry", {});

        raw = response.ok ? await response.json().catch(() => null) : null;
      } catch {
        raw = null;
      }

      const resolved = resolveOnlineModels(raw);

      if (resolved.errors.length > 0) {
        console.log("ocade.registry", JSON.stringify({ source: resolved.source, rejected: resolved.errors.length }));
      }

      return resolved.models;
    },
    /*
     * Fails closed: a counter that cannot be read refuses the request, so a
     * fault in it can never be used to spend past a provider's quota.
     */
    async providerUsage() {
      const response = await serviceRpc(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "ocade_read_provider_usage", {
        p_day: utcDay(),
      });

      const value: unknown = response.ok ? await response.json() : null;

      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error("Provider usage unavailable");
      }

      return Object.fromEntries(Object.entries(value).filter(([, count]) => typeof count === "number"));
    },
    async recordProviderCall(provider) {
      const response = await serviceRpc(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "ocade_increment_provider_usage", {
        p_provider: provider,
        p_day: utcDay(),
      });

      if (!response.ok) {throw new Error("Provider usage unavailable");}
    },
    async verifyJwt(token) {
      const auth = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: `Bearer ${token}` } },
      });

      const { data, error } = await auth.auth.getUser(token);

      if (error || !data.user) {return null;}

      try {
        const response = await serviceRpc(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "ocade_read_provider_key", {
          p_user_id: data.user.id,
        });

        if (!response.ok) {throw new Error("Credential selection unavailable");}
        const key: unknown = await response.json();

        if (key !== null && typeof key !== "string") {throw new Error("Credential selection unavailable");}
        credentials.selectCustomer(key);
      } catch { credentials.unavailable(); }

      return { userId: data.user.id };
    },
    async claimPermit({ userId, permit }) {
      const response = await serviceRpc(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "ocade_claim_generation_transport", {
        p_user_id: userId,
        p_permit_id: permit.id,
        p_generation_id: permit.generationId,
        p_idempotency_key: permit.idempotencyKey,
        p_surface: permit.surface,
      });

      // A database that cannot answer is unavailable, not a refusal: the permit was not judged.
      if (!response.ok) {throw new Error("The generation permit could not be verified.");}

      const value = await response.json().catch(() => false);

      return value === true
        ? { ok: true as const }
        : {
            ok: false as const,
            reason: "The generation permit is invalid or was already used.",
          };
    },
    async finalizePermit({ userId, permit }) {
      // One use, charged here the moment the answer is complete. The browser's
      // own finalize then finds it settled; its "release" can no longer refund it.
      const response = await serviceRpc(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "ocade_finalize_generation_permit", {
        p_user_id: userId,
        p_idempotency_key: permit.idempotencyKey,
        p_cost_hundredths: 100,
      });

      if (!response.ok) {
        // Status only: the body can name the account or the key path.
        console.log("ocade.settlement_failure", JSON.stringify({ status: response.status }));
        throw new Error("The generation permit could not be settled.");
      }
    },
    async callProvider({ model, body, signal, slot }) {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
        {
          method: "POST",
          // The slot the handler chose. The key itself never leaves this file,
          // and never appears in a log line, a response or an error.
          headers: { "Content-Type": "application/json", "x-goog-api-key": credentials.forSlot(slot) },
          body: JSON.stringify(body),
          signal,
        },
      );

      // Enumerated transport metadata only: provider error bodies can contain
      // request data or credentials and must never enter application logs.
      console.log("ocade.provider", JSON.stringify({ slot, status: response.status }));

      if (!response.ok) {
        const detail = await response.clone().json().catch(() => null);
        const status = detail?.error?.status;

        const known = new Set(["INVALID_ARGUMENT", "UNAUTHENTICATED", "PERMISSION_DENIED",
          "NOT_FOUND", "RESOURCE_EXHAUSTED", "UNAVAILABLE", "INTERNAL", "DEADLINE_EXCEEDED"]);

        console.log("ocade.provider_failure", JSON.stringify({
          slot, status: known.has(status) ? status : "UNKNOWN",
        }));
      }

      return response;
    },
  });
});
