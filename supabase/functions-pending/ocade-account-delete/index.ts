/**
 * Deploy with JWT verification off (`--no-verify-jwt`). The handler verifies the user JWT itself with
 * getUser, which is the check the gateway would otherwise do. The request step runs under the user's
 * own token, because the second-factor gate reads auth.uid() and the aal claim. The purge job is
 * authenticated by the platform secret key in the apikey header, checked in the handler.
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.110.7";

import { fail } from "../_shared/http.ts";
import { platformKey } from "../_shared/service.ts";
import { lastProofFromToken, sameSecret } from "./credentials.ts";
import { handleAccountDelete } from "./handler.ts";
import { purgeDueAccounts, type PendingAccount } from "./purge.ts";
import { refusalFor } from "./state.ts";

const env = (name: string) => Deno.env.get(name);
const url = env("SUPABASE_URL") ?? "";
const publicKey = platformKey(env, "SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY");
const serviceKey = platformKey(env, "SUPABASE_SECRET_KEYS", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const verifier = createClient(url, publicKey, options);
const service: SupabaseClient = createClient(url, serviceKey, options);

/** A client that sends the user's own token, so auth.uid() and the aal claim are the user's. */
function asUser(token: string): SupabaseClient {
  return createClient(url, publicKey, { ...options, global: { headers: { Authorization: `Bearer ${token}` } } });
}

/** Profiles with a pending request. Already-purged accounts have no profile row, so they are not listed. */
async function listRequested(): Promise<PendingAccount[]> {
  const { data, error } = await service
    .from("profiles")
    .select("id, deletion_requested_at")
    .not("deletion_requested_at", "is", null);

  if (error) {throw new Error("purge list failed");}

  return (data as { id: string; deletion_requested_at: string }[]).map((row) => ({
    userId: row.id,
    requestedAt: new Date(row.deletion_requested_at),
  }));
}

Deno.serve(async (request) => {
  try {
    return await handleAccountDelete(request, {
      async verifyUser(token) {
        const { data, error } = await verifier.auth.getUser(token);

        if (error || !data.user) {return null;}

        return { userId: data.user.id, lastProofAt: lastProofFromToken(token) };
      },
      now: () => new Date(),
      async requestDeletion(token) {
        const { data, error } = await asUser(token).rpc("ocade_request_account_deletion");

        if (error) {return { ok: false, refusal: refusalFor(error.details) };}

        return { ok: true, requestedAt: new Date(data as string) };
      },
      async endSessions(token) {
        const { error } = await service.auth.admin.signOut(token, "global");

        if (error) {throw new Error("session end failed");}
      },
      async deleteProviderKey(userId) {
        const { error } = await service.rpc("ocade_delete_provider_key", { p_user_id: userId });

        if (error) {throw new Error("provider key delete failed");}
      },
      isServiceKey: (presented) => sameSecret(presented, serviceKey),
      purge: () =>
        purgeDueAccounts({
          listRequested,
          async deleteAuthUser(userId) {
            const { error } = await service.auth.admin.deleteUser(userId);

            if (error) {throw new Error("auth user delete failed");}
          },
          now: () => new Date(),
        }),
    });
  } catch {
    // Any unexpected failure is a safe-to-retry 500 with no detail.
    return fail(500, "delete_failed");
  }
});
