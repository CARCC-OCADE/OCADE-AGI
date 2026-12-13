/**
 * Second-factor (TOTP) state and enrolment. Reconstructed from the MFA block in
 * `_ssr/router-CbuqDVNT.mjs` and `_ssr/mfa-Dp7-qHhf.mjs` (a one-line re-export stub).
 */
import { loadSupabaseClient } from "../../integrations/supabase/client";

type SupabaseLike = Awaited<ReturnType<typeof loadSupabaseClient>>;

export interface AssuranceLevel {
  current: "aal1" | "aal2";
  next: "aal1" | "aal2";
}

export interface FactorSummary {
  id: string;
  name: string;
  verified: boolean;
  createdAt: string | null;
}

async function client(override?: SupabaseLike): Promise<SupabaseLike> {
  if (override) return override;
  return loadSupabaseClient();
}

/** Say what went wrong in words the person can act on. Never invents a reason. */
export function describeMfaError(error: { message?: string; code?: string } | null | undefined): string {
  const raw = error?.message ?? "";
  const code = error?.code ?? "";
  if (/invalid.*(totp|code)|code.*invalid/i.test(raw) || code === "mfa_verification_failed") {
    return "That code was not accepted. Codes change every thirty seconds. Wait for the next one and try again.";
  }
  if (/expired|challenge.*not.*found/i.test(raw) || code === "mfa_challenge_expired") {
    return "That code took too long to arrive. Ask for a new one and enter the next code your app shows.";
  }
  if (/rate.?limit|too many/i.test(raw) || code === "over_request_rate_limit") {
    return "Too many attempts just now. Wait a minute before trying again. This limit is what stops someone guessing codes.";
  }
  if (/already.*enrolled|factor.*exists|friendly.?name/i.test(raw)) {
    return "There is already a factor with that name on this account. Give this one a different name so you can tell them apart.";
  }
  if (/aal2|assurance/i.test(raw) || code === "insufficient_aal") {
    return "Confirm the code from your authenticator app before making this change.";
  }
  return raw || "That did not work. Try again in a moment.";
}

/** Where the session stands: `aal1` (one factor proved) or `aal2` (both). */
export async function currentAssurance(override?: SupabaseLike): Promise<AssuranceLevel> {
  const supabase = await client(override);
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel(token ?? undefined);
  if (error) throw new Error(describeMfaError(error));
  return {
    current: data?.currentLevel === "aal2" ? "aal2" : "aal1",
    next: data?.nextLevel === "aal2" ? "aal2" : "aal1",
  };
}

/** Every factor on the account, verified or not. */
export async function listFactors(override?: SupabaseLike): Promise<FactorSummary[]> {
  const { data, error } = await (await client(override)).auth.mfa.listFactors();
  if (error) throw new Error(describeMfaError(error));
  return (data?.all ?? []).map((factor) => ({
    id: factor.id,
    name: factor.friendly_name ?? "Authenticator app",
    verified: factor.status === "verified",
    createdAt: factor.created_at ?? null,
  }));
}

/** Only the factors that actually protect the account. */
export async function listVerifiedFactors(override?: SupabaseLike): Promise<FactorSummary[]> {
  return (await listFactors(override)).filter((factor) => factor.verified);
}

/** Begin enrolling an authenticator app. The factor protects nothing until `verifyEnrollment` succeeds. */
export async function startEnrollment(friendlyName: string, override?: SupabaseLike) {
  const name = friendlyName.trim();
  if (!name) throw new Error("Give this device a name, so you can tell it from the next one.");
  if (name.length > 60) throw new Error("That name is too long. Thirty characters is plenty.");
  const { data, error } = await (await client(override)).auth.mfa.enroll({
    factorType: "totp",
    friendlyName: name,
    issuer: "OCADE",
  });
  if (error) throw new Error(describeMfaError(error));
  if (!data?.totp?.uri || !data.totp.secret) throw new Error("OCADE could not start the setup. Try again in a moment.");
  return {
    factorId: data.id,
    uri: data.totp.uri,
    secret: data.totp.secret,
    qr: data.totp.qr_code || null,
  };
}

/** Finish enrolment by proving the app produces the right code (challenge, then verify). */
export async function verifyEnrollment(factorId: string, code: string, override?: SupabaseLike): Promise<void> {
  const supabase = await client(override);
  const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId });
  if (challengeError) throw new Error(describeMfaError(challengeError));
  const { error } = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code: code.replace(/\D/g, ""),
  });
  if (error) throw new Error(describeMfaError(error));
}

/** Answer a login challenge for an already-enrolled factor. Same two calls; kept separate for the screen's meaning. */
export function answerChallenge(factorId: string, code: string, override?: SupabaseLike): Promise<void> {
  return verifyEnrollment(factorId, code, override);
}

/** Remove a factor. Supabase requires `aal2` and refuses otherwise; the server is the check that matters. */
export async function removeFactor(factorId: string, override?: SupabaseLike): Promise<void> {
  const { error } = await (await client(override)).auth.mfa.unenroll({ factorId });
  if (error) throw new Error(describeMfaError(error));
}

/** Best-effort removal of abandoned enrolments. A failure here must never stop someone enrolling. */
export async function discardUnverifiedFactors(override?: SupabaseLike): Promise<number> {
  let removed = 0;
  for (const factor of await listFactors(override)) {
    if (factor.verified) continue;
    try {
      await removeFactor(factor.id, override);
      removed += 1;
    } catch {
      /* best effort: the abandoned factor stays until the next attempt */
    }
  }
  return removed;
}
