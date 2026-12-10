/**
 * Client-side password rules for the reset form. They run before any request, so a short
 * password never reaches the Auth API. The server still applies its own policy, and its
 * answer is shown when it refuses a value the form accepted.
 */

export const PASSWORD_MIN_LENGTH = 8;
/** bcrypt, which Supabase Auth uses, ignores everything past 72 bytes. A longer value would be silently truncated. */
export const PASSWORD_MAX_BYTES = 72;

/** The message for a password the form must not send, or null when it may be sent. */
export function passwordProblem(value: string): string | null {
  if (value.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (new TextEncoder().encode(value).length > PASSWORD_MAX_BYTES) {
    return `Use at most ${PASSWORD_MAX_BYTES} bytes. Some characters take more than one byte.`;
  }
  return null;
}
