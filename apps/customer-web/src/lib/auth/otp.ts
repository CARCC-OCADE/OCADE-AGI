/**
 * One-time code helpers for the email sign-in screen.
 *
 * Reconstructed from `_ssr/otp-BcrQumtW.mjs`. The copy strings are the bundle's.
 */

/** Seconds still to wait, or 0 when a resend is allowed.
 *
 * A `lastSentAt` in the future (a clock that moved backwards, a restored tab)
 * is clamped rather than trusted, so a bad timestamp cannot lock the button
 * out for hours.
 */
export function secondsUntilResend(lastSentAt: number | null, now: number, cooldownSeconds = 60): number {
  if (lastSentAt === null) return 0;
  const elapsed = (now - lastSentAt) / 1000;
  if (!Number.isFinite(elapsed) || elapsed < 0) return cooldownSeconds;
  return Math.max(0, Math.ceil(cooldownSeconds - elapsed));
}

/** The label on the resend control, read aloud as well as shown. */
export function describeResend(seconds: number): string {
  if (seconds <= 0) return "Didn't get it? Send another code";
  if (seconds === 1) return "You can request another code in 1 second";
  return `You can request another code in ${seconds} seconds`;
}

/** A provider error, said in OCADE's own words.
 *
 * Never render the provider's text (it names the provider and internal
 * endpoints). Never confirm whether an account exists: "no user found" and
 * "wrong code" become the same sentence.
 */
export function friendlyOtpError(raw: string): string {
  const text = raw.toLowerCase();
  if (/rate|too many|429|only request|security purposes/.test(text)) return "Too many requests just now. Wait a minute, then ask for another code.";
  if (/expired|expire/.test(text)) return "That code has expired. Ask for a new one and enter it within a few minutes.";
  if (/invalid|incorrect|not found|no user|token/.test(text)) return "That code did not match. Check the digits, or ask for a new one.";
  if (/network|fetch|timeout|offline/.test(text)) return "OCADE could not reach the sign-in service. Check your connection and try again.";
  return "That did not work. Ask for a new code and try again.";
}

/** What to say after asking for a code, whatever actually happened. Identical for
 * "sent" and "no such account", so the reply does not answer an attacker's question. */
export const OTP_SENT_NOTICE =
  "If that address can receive one, a one-time code is on its way. It expires shortly.";
