/**
 * Deploy with JWT verification off (`--no-verify-jwt`). The handler verifies the user JWT itself with
 * getUser, which is the check the gateway would otherwise do. The request step runs under the user's
 * own token, because the second-factor gate reads auth.uid() and the aal claim.
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.110.7";

import { fail } from "../_shared/http.ts";
import { platformKey } from "../_shared/service.ts";
import { handleAccountDelete } from "./handler.ts";
import { refusalFor } from "./state.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const publicKey = platformKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY");
const serviceKey = platformKey("SUPABASE_SECRET_KEYS", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const verifier = createClient(url, publicKey, options);
const service: SupabaseClient = createClient(url, serviceKey, options);

/** A client that sends the user's own token, so auth.uid() and the aal claim are the user's. */
function asUser(token: string): SupabaseClient {
  return createClient(url, publicKey, { ...options, global: { headers: { Authorization: `Bearer ${token}` } } });
}

Deno.serve(async (request) => {
  try {
    return await handleAccountDelete(request, {
      async verifyUser(token) {
        const { data, error } = await verifier.auth.getUser(token);

        return error || !data.user ? null : { userId: data.user.id };
      },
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
    });
  } catch {
    // Any unexpected failure is a safe-to-retry 500 with no detail.
    return fail(500, "delete_failed");
  }
});
