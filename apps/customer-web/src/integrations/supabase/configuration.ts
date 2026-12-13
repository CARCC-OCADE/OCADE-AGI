/**
 * Resolve the public Supabase binding. Reconstructed from
 * `src/integrations/supabase/configuration.ts` (bundle `__index.mjs`, `_ssr/ssr.mjs`).
 *
 * DIFFERENCE FROM THE BUNDLE. The deployed bundle hard-codes the project URL and
 * publishable key inside `getSupabaseBrowserConfiguration`. This reconstruction reads
 * them from the build environment instead (`VITE_SUPABASE_URL`,
 * `VITE_SUPABASE_PUBLISHABLE_KEY`). Only the PUBLISHABLE key belongs here; no
 * service-role key is ever read by this app.
 */

export interface SupabaseBrowserConfiguration {
  configured: boolean;
  url: string | undefined;
  publishableKey: string | undefined;
  missing: string[];
}

export function resolveSupabaseBrowserConfiguration(input: {
  url?: string | null;
  publishableKey?: string | null;
}): SupabaseBrowserConfiguration {
  const missing: string[] = [];
  if (!input.url) missing.push("VITE_SUPABASE_URL");
  if (!input.publishableKey) missing.push("VITE_SUPABASE_PUBLISHABLE_KEY");
  return {
    configured: missing.length === 0,
    url: input.url || undefined,
    publishableKey: input.publishableKey || undefined,
    missing,
  };
}

/** Resolve configuration without creating a client. Public pages keep working when it is absent;
 * authenticated features fail closed instead of silently using another project. */
export function getSupabaseBrowserConfiguration(): SupabaseBrowserConfiguration {
  return resolveSupabaseBrowserConfiguration({
    url: import.meta.env.VITE_SUPABASE_URL,
    publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  });
}
