/**
 * Deno entry for the companion model proxy. The routes live in handler.ts and the routing order
 * in routing.ts; this file only binds the runtime: environment secrets, the Auth check and the network.
 */
import { createClient } from "npm:@supabase/supabase-js@2.110.7";

import { createCompanionHandler } from "./handler.ts";
import { platformKey } from "../_shared/service.ts";

const env = (name: string): string | undefined => Deno.env.get(name);
const SUPABASE_URL = env("SUPABASE_URL") ?? "";
const PUBLIC_KEY = platformKey(env, "SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY");
const SERVICE_KEY = platformKey(env, "SUPABASE_SECRET_KEYS", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");

const handler = createCompanionHandler({
  supabaseUrl: SUPABASE_URL,
  serviceKey: SERVICE_KEY,
  env,
  fetch: (input, init) => fetch(input, init),
  verifyToken: async (token) => {
    const auth = createClient(SUPABASE_URL, PUBLIC_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await auth.auth.getUser(token);

    return error || !data.user ? null : data.user.id;
  },
  log: (line) => console.log(line),
});

Deno.serve((request) => handler(request));
