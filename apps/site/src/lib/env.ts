/**
 * Supabase values reaching the browser: the project URL and the publishable key.
 * A service-role key must never be bundled, so a key that decodes as a
 * service_role JWT, or carries the `sb_secret_` prefix, is treated as missing.
 * (VITE_COMPANION_DOWNLOAD_URL is also public; it is a link, not a credential.)
 */

export function isServiceKey(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))) as {
      role?: unknown;
    };
    return payload.role === "service_role";
  } catch {
    return false;
  }
}

export interface SupabaseConfig {
  url: string;
  publishableKey: string;
}

export interface PublicSupabaseEnv {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

/** Returns null when the build lacks a usable public configuration. */
export function readSupabaseConfig(env: PublicSupabaseEnv): SupabaseConfig | null {
  const url = env.VITE_SUPABASE_URL?.trim() ?? "";
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
  if (!url || !publishableKey || isServiceKey(publishableKey)) return null;
  try {
    new URL(url);
  } catch {
    return null;
  }
  return { url, publishableKey };
}
