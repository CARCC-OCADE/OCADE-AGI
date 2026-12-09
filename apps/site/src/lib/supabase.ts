import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSupabaseConfig } from "./env";

/**
 * Single browser client. It is null when the build has no usable public config,
 * and the UI then shows a configuration notice instead of making requests.
 * PKCE is used for both Google OAuth and magic links; supabase-js completes the
 * code exchange on load, and onAuthStateChange reports the resulting session.
 */
// The two public settings are named one by one. Passing `import.meta.env` whole makes Vite inline
// every VITE_ variable into the bundle, including any that is not meant for the browser.
export const supabaseConfig = readSupabaseConfig({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
});

export const supabase: SupabaseClient | null = supabaseConfig
  ? createClient(supabaseConfig.url, supabaseConfig.publishableKey, {
      auth: { flowType: "pkce", persistSession: true, detectSessionInUrl: true },
    })
  : null;
