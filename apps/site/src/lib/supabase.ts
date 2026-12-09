import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSupabaseConfig } from "./env";

/**
 * Single browser client. It is null when the build has no usable public config,
 * and the UI then shows a configuration notice instead of making requests.
 * PKCE is used for both Google OAuth and magic links; supabase-js completes the
 * code exchange on load, and onAuthStateChange reports the resulting session.
 */
export const supabaseConfig = readSupabaseConfig(import.meta.env);

export const supabase: SupabaseClient | null = supabaseConfig
  ? createClient(supabaseConfig.url, supabaseConfig.publishableKey, {
      auth: { flowType: "pkce", persistSession: true, detectSessionInUrl: true },
    })
  : null;
