import type { SupabaseClient } from "@supabase/supabase-js";

const CODE = /^\d{6}$/;

export interface TotpFactor {
  id: string;
  friendlyName: string | null;
}

export interface TotpEnrolment {
  factorId: string;
  /** SVG data URI of the QR code. Rendered as an image, never as markup. */
  qrCode: string;
  /** The same key as text, for apps that cannot scan. */
  secret: string;
}

export class TwoFactorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TwoFactorError";
  }
}

export const BAD_CODE_MESSAGE = "That code did not work. Enter the code your authenticator app shows now, then try again.";
export const CODE_SHAPE_MESSAGE = "Enter all six digits from your authenticator app.";
export const RATE_LIMIT_MESSAGE = "Too many attempts for now. Wait a minute, then enter the code your app shows next.";
export const RECENT_SIGN_IN_MESSAGE = "Confirm it is you first. Sign in again with your code, then remove it.";
const GENERIC = "We could not complete that. Your sign-in is unchanged. Try again in a moment.";

export function isSixDigits(code: string): boolean {
  return CODE.test(code);
}

function failure(error: { status?: number; code?: string } | null, fallback = GENERIC): TwoFactorError {
  if (error?.status === 429) return new TwoFactorError(RATE_LIMIT_MESSAGE);
  if (error?.code === "insufficient_aal") return new TwoFactorError(RECENT_SIGN_IN_MESSAGE);
  return new TwoFactorError(fallback);
}

/** Verified TOTP factors only (listFactors hides unverified ones). */
export async function listTotp(client: SupabaseClient): Promise<TotpFactor[]> {
  const { data, error } = await client.auth.mfa.listFactors();
  if (error) throw failure(error);
  return data.totp.map((f) => ({ id: f.id, friendlyName: f.friendly_name ?? null }));
}

export async function startEnrolment(client: SupabaseClient): Promise<TotpEnrolment> {
  const { data, error } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` });
  if (error || !data) throw failure(error);
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

/** Proves the app holds the key. The factor is not usable until this succeeds. */
export async function confirmEnrolment(client: SupabaseClient, factorId: string, code: string): Promise<void> {
  if (!CODE.test(code)) throw new TwoFactorError(CODE_SHAPE_MESSAGE);
  const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({ factorId });
  if (challengeError || !challenge) throw failure(challengeError);
  const { error } = await client.auth.mfa.verify({ factorId, challengeId: challenge.id, code });
  if (error) throw failure(error, BAD_CODE_MESSAGE);
}

/** Drops an enrolment that was never confirmed. Errors are ignored: it is not usable anyway. */
export async function abandonEnrolment(client: SupabaseClient, factorId: string): Promise<void> {
  await client.auth.mfa.unenroll({ factorId });
}

/** Removing a factor needs an aal2 session; Supabase answers insufficient_aal otherwise. */
export async function removeTotp(client: SupabaseClient, factorId: string): Promise<void> {
  const { error } = await client.auth.mfa.unenroll({ factorId });
  if (error) throw failure(error);
}
