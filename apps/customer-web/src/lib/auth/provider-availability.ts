/**
 * Which sign-in methods the Supabase project offers. Reconstructed from the
 * `ASSUME_AVAILABLE` / `fetchAuthProviderAvailability` block in `_ssr/router-CbuqDVNT.mjs`.
 */
import { getSupabaseBrowserConfiguration, type SupabaseBrowserConfiguration } from "../../integrations/supabase/configuration";

export interface AuthProviderAvailability {
  google: boolean;
  emailDelivery: boolean;
}

/** Offered when the project cannot be asked: a sign-in screen that cannot be used is worse. */
export const ASSUME_AVAILABLE: AuthProviderAvailability = { google: true, emailDelivery: true };

export function readAuthProviderAvailability(settings: unknown): AuthProviderAvailability {
  const external = (settings as { external?: Record<string, unknown> } | null)?.external;
  if (!external || typeof external !== "object") return ASSUME_AVAILABLE;
  const flag = (name: string) => external[name] === undefined || external[name] === true;
  return { google: flag("google"), emailDelivery: flag("email") };
}

/** Ask the project what it offers. Never throws: every failure resolves to `ASSUME_AVAILABLE`. */
export async function fetchAuthProviderAvailability(
  configuration: SupabaseBrowserConfiguration = getSupabaseBrowserConfiguration(),
  fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
): Promise<AuthProviderAvailability> {
  if (!configuration.configured || !configuration.url || !configuration.publishableKey) return ASSUME_AVAILABLE;
  try {
    const response = await fetcher(`${configuration.url.replace(/\/$/, "")}/auth/v1/settings`, {
      headers: { apikey: configuration.publishableKey },
    });
    if (!response.ok) return ASSUME_AVAILABLE;
    return readAuthProviderAvailability(await response.json());
  } catch {
    return ASSUME_AVAILABLE;
  }
}
