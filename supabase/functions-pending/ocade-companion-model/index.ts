/**
 * Deployment wiring for the companion model proxy. The flow lives in handler.ts; this file
 * only binds it to the real Auth server, the service role, the provider network and the logs.
 */
import { createClient } from "npm:@supabase/supabase-js@2.110.7";

import { platformKey, serviceGet, serviceRpc } from "../_shared/service.ts";
import { type CompanionEnvironment, handleCompanion } from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const PUBLIC_KEY = platformKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY");
const SERVICE_KEY = platformKey("SUPABASE_SECRET_KEYS", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");

const environment: CompanionEnvironment = {
  async verifyToken(token) {
    const auth = createClient(SUPABASE_URL, PUBLIC_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await auth.auth.getUser(token);

    return error || !data.user ? null : data.user.id;
  },
  serviceGet: (pathAndQuery) => serviceGet(SUPABASE_URL, SERVICE_KEY, pathAndQuery),
  serviceRpc: (name, body) => serviceRpc(SUPABASE_URL, SERVICE_KEY, name, body),
  secret: (name) => Deno.env.get(name) ?? "",
  upstream: (url, init) => fetch(url, init),
  log: (fields) => console.log("ocade.companion", JSON.stringify(fields)),
};

Deno.serve((request) => handleCompanion(request, environment));
