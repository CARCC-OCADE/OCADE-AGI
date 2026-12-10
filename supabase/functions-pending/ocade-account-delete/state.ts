/**
 * Account deletion state machine. Pure: no I/O, so the Node tests exercise the rules the SQL request
 * function and the purge job both depend on.
 *
 *   active --request--> deletion_requested --(24h elapsed, purge job)--> auth user removed
 *
 * A request on a pending account keeps the original time. The clock starts once, so repeating the
 * request cannot push the purge out.
 */

export const GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * A deletion request needs a sign-in or second-factor proof this recent. Fixed in code on purpose:
 * it is a security bound, not a deployment setting. The SQL gate (ocade_recent_proof_window, 10
 * minutes) also applies, so the stricter of the two is what a request actually meets.
 */
export const RECENT_AUTH_MS = 5 * 60 * 1000;

export type AccountState =
  | { readonly kind: "active" }
  | { readonly kind: "deletion_requested"; readonly requestedAt: Date };

/** Applies a deletion request. Mirrors ocade_request_account_deletion (COALESCE keeps the first time). */
export function applyRequest(state: AccountState, now: Date): AccountState {
  if (state.kind === "deletion_requested") {return state;}

  return { kind: "deletion_requested", requestedAt: now };
}

export function purgeAfter(requestedAt: Date): Date {
  return new Date(requestedAt.getTime() + GRACE_MS);
}

/**
 * True when the last proof is within RECENT_AUTH_MS of now, inclusive. No proof, or a proof stamped
 * in the future, is refused, as ocade_session_last_proof_at and the SQL gate refuse it.
 */
export function isRecentAuth(lastProofAt: Date | null, now: Date): boolean {
  if (lastProofAt === null) {return false;}

  const age = now.getTime() - lastProofAt.getTime();

  return age >= 0 && age <= RECENT_AUTH_MS;
}

/** True once the grace period has fully elapsed. Exactly at the boundary the purge is due. */
export function isPurgeDue(requestedAt: Date, now: Date): boolean {
  return now.getTime() >= purgeAfter(requestedAt).getTime();
}

/**
 * Refusals the request function can raise, keyed by the SQLSTATE detail it sends. Anything else is
 * `failed`. The mapping lives here so the handler never sees a database message.
 */
export const REQUEST_REFUSALS: Readonly<Record<string, Refusal>> = {
  authentication_required: "unauthenticated",
  factor_required: "second_factor_required",
  reauthentication_required: "reauthentication_required",
  profile_missing: "profile_missing",
};

export type Refusal = "unauthenticated" | "second_factor_required" | "reauthentication_required" | "profile_missing" | "failed";

export function refusalFor(detail: string | null | undefined): Refusal {
  if (!detail || !Object.hasOwn(REQUEST_REFUSALS, detail)) {return "failed";}

  return REQUEST_REFUSALS[detail];
}
