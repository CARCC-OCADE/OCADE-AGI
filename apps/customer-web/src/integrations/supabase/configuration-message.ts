/**
 * The one sentence the app says when the Supabase binding is absent.
 * Reconstructed from `_ssr/configuration-message-BG8EKQxv.mjs`.
 *
 * It names the variables and never their values: a configuration error is not a
 * reason to print a credential into a log.
 */
export function missingSupabaseConfigurationMessage(missing: readonly string[]): string {
  return `Missing Supabase environment variable(s): ${missing.join(", ")}. Set them on this deployment before signing in; OCADE fails closed rather than reaching another project.`;
}
