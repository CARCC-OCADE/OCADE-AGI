import type { SupabaseClient } from "@supabase/supabase-js";

/** What the second-factor gate shows. "clear" lets the protected content through. */
export type SecondFactorState =
  | { status: "clear" }
  | { status: "checking" }
  | { status: "challenge"; factorId: string }
  | { status: "error" };

/**
 * Decides whether the current session still owes a TOTP code. A session at aal1 whose user has a
 * verified TOTP factor must be raised to aal2. A user with no TOTP factor is never asked to enrol.
 */
export async function findSecondFactor(client: SupabaseClient): Promise<SecondFactorState> {
  const { data: levels, error: levelError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (levelError) return { status: "error" };
  // nextLevel is aal2 only when the user has at least one verified factor, so most users stop here.
  if (levels.currentLevel !== "aal1" || levels.nextLevel !== "aal2") return { status: "clear" };

  const { data: factors, error: factorsError } = await client.auth.mfa.listFactors();
  if (factorsError) return { status: "error" };
  // listFactors returns only verified factors, so the first TOTP entry is usable as-is.
  const totp = factors.totp[0];
  return totp ? { status: "challenge", factorId: totp.id } : { status: "clear" };
}
