/**
 * Deploy with JWT verification off (`--no-verify-jwt`). Device routes authenticate with the device
 * token issued by ocade-device-pair, so the gateway's user-JWT check must not apply. Owner routes
 * (/start, /control) check the user JWT themselves with getUser, and read the device through a
 * client that carries that JWT so RLS decides ownership.
 */
import { createClient } from "npm:@supabase/supabase-js@2.110.7";

import { fail } from "../_shared/http.ts";
import { platformKey } from "../_shared/service.ts";
import { handleDeviceTasks } from "./handler.ts";
import { createOwnerStore, createTaskStore } from "./store.ts";

const env = (name: string) => Deno.env.get(name);
const url = env("SUPABASE_URL") ?? "";
const publicKey = platformKey(env, "SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY");
const serviceKey = platformKey(env, "SUPABASE_SECRET_KEYS", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const auth = createClient(url, publicKey, options);
const service = createClient(url, serviceKey, options);
const store = createTaskStore(service);
const owner = createOwnerStore(
  service,
  (jwt) => createClient(url, publicKey, { ...options, global: { headers: { Authorization: `Bearer ${jwt}` } } }),
);

Deno.serve(async (request) => {
  try {
    return await handleDeviceTasks(request, {
      store,
      owner,
      async verifyUser(jwt) {
        const { data, error } = await auth.auth.getUser(jwt);

        return error || !data.user ? null : data.user.id;
      },
      now: () => new Date(),
    });
  } catch {
    // Store failures carry no detail to the caller.
    return fail(503, "service_unavailable");
  }
});
