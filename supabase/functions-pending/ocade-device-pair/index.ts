/**
 * Deploy with JWT verification off (`--no-verify-jwt`). /start checks the user JWT itself with
 * getUser; /complete is called by the companion with the publishable key only.
 */
import { createClient } from "npm:@supabase/supabase-js@2.110.7";

import { randomCode, randomHex, randomToken } from "../_shared/crypto.ts";
import { fail } from "../_shared/http.ts";
import { platformKey } from "../_shared/service.ts";
import { handleDevicePair } from "./handler.ts";
import { createPairStore } from "./store.ts";

const env = (name: string) => Deno.env.get(name);
const url = env("SUPABASE_URL") ?? "";
const publicKey = platformKey(env, "SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY");
const serviceKey = platformKey(env, "SUPABASE_SECRET_KEYS", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const auth = createClient(url, publicKey, options);
const store = createPairStore(createClient(url, serviceKey, options));

Deno.serve(async (request) => {
  try {
    return await handleDevicePair(request, {
      store,
      async verifyUser(token) {
        const { data, error } = await auth.auth.getUser(token);

        return error || !data.user ? null : data.user.id;
      },
      now: () => new Date(),
      randomCode,
      randomSalt: () => randomHex(16),
      randomToken,
    });
  } catch {
    // Store and crypto failures carry no detail to the caller.
    return fail(503, "service_unavailable");
  }
});
