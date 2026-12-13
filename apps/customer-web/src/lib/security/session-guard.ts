/**
 * Server-side request guards for server functions. Reconstructed from
 * `_ssr/session-middleware-tIUL6slc.mjs`.
 *
 * `requireSupabaseAuth` verifies the caller's bearer token with the publishable key and
 * exposes a caller-scoped Supabase client (row level security applies to every query).
 * `requireSession` adds the second-factor check (AAL2) on top.
 *
 * The service-role client is deliberately absent: nothing here reads SUPABASE_SERVICE_ROLE_KEY.
 */
import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { missingSupabaseConfigurationMessage } from "../../integrations/supabase/configuration-message";

/** The verified JWT claims this guard reads. */
export interface Claims {
  sub?: string;
  session_id?: string;
  exp?: number;
  aal?: string;
  [key: string]: unknown;
}

interface ServerEnv {
  readonly SUPABASE_URL?: string;
  readonly SUPABASE_PUBLISHABLE_KEY?: string;
}

/**
 * Server runtime environment (Cloudflare Worker bindings or Node `process.env`). Read through
 * `globalThis` so no Node typings are needed; the names match the bundle exactly.
 */
function serverEnv(): ServerEnv {
  const runtime = globalThis as { process?: { env?: Record<string, string | undefined> } };
  return runtime.process?.env ?? {};
}

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

/**
 * Supabase sends the key both as `apikey` and, for legacy keys, as a bearer token. For the
 * new key format the bearer must be the user's JWT, so the key is removed from Authorization.
 */
function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined);
    if (init?.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    if (isNewSupabaseApiKey(supabaseKey) && headers.get("Authorization") === `Bearer ${supabaseKey}`) {
      headers.delete("Authorization");
    }
    headers.set("apikey", supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

export const requireSupabaseAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const SUPABASE_URL = serverEnv().SUPABASE_URL;
  const SUPABASE_PUBLISHABLE_KEY = serverEnv().SUPABASE_PUBLISHABLE_KEY;
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    const missing = [
      ...(!SUPABASE_URL ? ["SUPABASE_URL"] : []),
      ...(!SUPABASE_PUBLISHABLE_KEY ? ["SUPABASE_PUBLISHABLE_KEY"] : []),
    ];
    const message = missingSupabaseConfigurationMessage(missing);
    console.error(`[Supabase] ${message}`);
    throw new Error(message);
  }

  const request = getRequest();
  if (!request?.headers) throw new Error("Unauthorized: No request headers available");
  const authHeader = request.headers.get("authorization");
  if (!authHeader) throw new Error("Unauthorized: No authorization header provided");
  if (!authHeader.startsWith("Bearer ")) throw new Error("Unauthorized: Only Bearer tokens are supported");
  const token = authHeader.replace("Bearer ", "");
  if (!token) throw new Error("Unauthorized: No token provided");
  if (token.split(".").length !== 3) throw new Error("Unauthorized: Invalid token");

  const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    global: {
      fetch: createSupabaseFetch(SUPABASE_PUBLISHABLE_KEY),
      headers: { Authorization: `Bearer ${token}` },
    },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await supabase.auth.getClaims(token);
  if (error || !data?.claims) throw new Error("Unauthorized: Invalid token");
  if (!data.claims.sub) throw new Error("Unauthorized: No user ID found in token");

  return next({ context: { supabase, userId: data.claims.sub, claims: data.claims as Claims } });
});

export const SESSION_ENDED = "Unauthorized: Session ended";

export class SecondFactorRequired extends Error {
  readonly reason = "factor_required" as const;
  constructor() {
    super("Confirm the code from your authenticator app to continue.");
    this.name = "SecondFactorRequired";
  }
}

type Standing = "ok" | "ended" | "factor_required";

const CACHE_MS = 5_000;
const CACHE_LIMIT = 5_000;
const answered = new Map<string, { at: number; standing: Standing }>();

/**
 * Asks the database whether this session satisfies the second-factor requirement. The answer
 * is cached for a few seconds per token so a page of server calls does not repeat the RPC.
 */
export async function sessionStanding(
  supabase: SupabaseClient,
  claims: Claims | undefined,
  now = Date.now(),
): Promise<Standing> {
  const key = `${String(claims?.sub)}:${String(claims?.session_id)}:${String(claims?.exp)}:${String(claims?.aal)}`;
  const held = answered.get(key);
  if (held && now - held.at < CACHE_MS) return held.standing;

  const { data, error } = await supabase.rpc("ocade_session_meets_second_factor");
  let standing: Standing;
  if (!error) {
    standing = data === true ? "ok" : "factor_required";
  } else if (error.code === "PT401" || error.hint === "session_ended") {
    standing = "ended";
  } else if (error.code === "42501" || error.hint === "factor_required") {
    standing = "factor_required";
  } else {
    throw new Error("OCADE could not check this session just now. Try again.");
  }

  if (answered.size > CACHE_LIMIT) answered.clear();
  answered.set(key, { at: now, standing });
  return standing;
}

export const requireSession = createMiddleware({ type: "function" })
  .middleware([requireSupabaseAuth])
  .server(async ({ next, context }) => {
    const standing = await sessionStanding(context.supabase, context.claims);
    if (standing === "ended") throw new Error(SESSION_ENDED);
    if (standing === "factor_required") throw new SecondFactorRequired();
    return next();
  });
