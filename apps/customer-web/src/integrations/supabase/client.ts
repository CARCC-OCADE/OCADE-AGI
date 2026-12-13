/**
 * The browser Supabase client. Reconstructed from `_ssr/client-fwjaTIgC.mjs`
 * (`src/integrations/supabase/client.ts`). Uses the publishable key only.
 *
 * Every request carries the publishable key as `apikey`. The access token of a
 * signed-in user is attached by the auth middleware, not here.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { missingSupabaseConfigurationMessage } from "./configuration-message";
import { getSupabaseBrowserConfiguration } from "./configuration";

/** Keys minted in the new `sb_publishable_` / `sb_secret_` format are not JWTs. */
function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createSupabaseFetch(supabaseKey: string) {
  return (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined);
    if (init?.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    // A new-format key is not a bearer token; sending it as Authorization would be refused.
    if (isNewSupabaseApiKey(supabaseKey) && headers.get("Authorization") === `Bearer ${supabaseKey}`) {
      headers.delete("Authorization");
    }
    headers.set("apikey", supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

function createSupabaseClient(): SupabaseClient {
  const config = getSupabaseBrowserConfiguration();
  if (!config.url || !config.publishableKey) {
    const message = missingSupabaseConfigurationMessage(config.missing);
    console.error(`[Supabase] ${message}`);
    throw new Error(message);
  }
  return createClient(config.url, config.publishableKey, {
    global: { fetch: createSupabaseFetch(config.publishableKey) },
    auth: { persistSession: true, autoRefreshToken: true, flowType: "pkce" },
  });
}

let instance: SupabaseClient | undefined;

/** Created on first use, so importing this module never reads configuration or touches the network. */
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop, receiver) {
    if (!instance) instance = createSupabaseClient();
    return Reflect.get(instance, prop, receiver);
  },
});

/** The same instance, awaited: used by route guards so they need no static import of the client. */
export function loadSupabaseClient(): Promise<SupabaseClient> {
  return Promise.resolve(supabase);
}
