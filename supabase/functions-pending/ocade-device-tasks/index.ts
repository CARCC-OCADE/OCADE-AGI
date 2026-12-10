/**
 * Deploy with JWT verification off (`--no-verify-jwt`). Every route authenticates with the device
 * token issued by ocade-device-pair, so the gateway's user-JWT check must not apply.
 */
import { createClient } from "npm:@supabase/supabase-js@2.110.7";

import { fail } from "../_shared/http.ts";
import { platformKey } from "../_shared/service.ts";
import { handleDeviceTasks } from "./handler.ts";
import { createTaskStore } from "./store.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = platformKey("SUPABASE_SECRET_KEYS", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");
const store = createTaskStore(createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } }));

Deno.serve(async (request) => {
  try {
    return await handleDeviceTasks(request, { store, now: () => new Date() });
  } catch {
    // Store failures carry no detail to the caller.
    return fail(503, "service_unavailable");
  }
});
