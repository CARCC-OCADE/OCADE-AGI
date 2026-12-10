/**
 * ocade-account-delete handler. Two callers share one entry point:
 *
 *   - The user: POST from the site origin with the user's JWT. Order: method, origin, JWT, recent
 *     sign-in, confirmation, then the request step (second factor, mark for deletion, revoke devices).
 *     After that the handler ends sessions and deletes provider keys. Each step is idempotent, so a
 *     retry after a 500 repeats them safely.
 *   - The purge job: POST with the platform secret key in the `apikey` header. It removes every
 *     account whose grace period has elapsed. It needs no Origin, and it never reads the body.
 */
import { bearerToken, bodyFailure, fail, isRecord, json, originAllowed, preflight, readJson } from "../_shared/http.ts";
import type { PurgeReport } from "./purge.ts";
import { isRecentAuth, purgeAfter, type Refusal } from "./state.ts";

const METHODS = "POST, OPTIONS";
export const CONFIRMATION = "DELETE";

export type RequestOutcome =
  | { readonly ok: true; readonly requestedAt: Date }
  | { readonly ok: false; readonly refusal: Refusal };

export interface VerifiedUser {
  readonly userId: string;
  /** The sign-in or second-factor proof time from the token's amr claim, or null if the token has none. */
  readonly lastProofAt: Date | null;
}

export interface DeletionDeps {
  /** The verified user behind an access token, or null. The id is never taken from the body. */
  verifyUser(token: string): Promise<VerifiedUser | null>;
  now(): Date;
  /** Runs the request function as the user, so the second-factor gate sees their session. */
  requestDeletion(token: string): Promise<RequestOutcome>;
  /** Signs the user out everywhere, using the service role and the user's own token. */
  endSessions(token: string): Promise<void>;
  deleteProviderKey(userId: string): Promise<void>;
  /** True only for the platform secret key. A constant-time compare, and never true for an empty key. */
  isServiceKey(presented: string): boolean;
  /** Removes the accounts whose grace period has elapsed. Failures are counted in the report, not thrown. */
  purge(): Promise<PurgeReport>;
}

/** Table dispatch from a refusal to its HTTP status. */
const REFUSAL_STATUS: Readonly<Record<Refusal, number>> = {
  unauthenticated: 401,
  second_factor_required: 403,
  reauthentication_required: 403,
  profile_missing: 409,
  failed: 500,
};

export async function handleAccountDelete(request: Request, deps: DeletionDeps): Promise<Response> {
  if (request.method === "OPTIONS") {return preflight(METHODS);}
  if (request.method !== "POST") {return fail(405, "method_not_allowed", METHODS);}

  const apikey = request.headers.get("apikey");

  if (apikey !== null && deps.isServiceKey(apikey)) {return await handlePurge(deps);}

  return await handleUserDelete(request, deps);
}

async function handlePurge(deps: DeletionDeps): Promise<Response> {
  let report: PurgeReport;

  try {
    report = await deps.purge();
  } catch {
    return fail(500, "purge_failed", METHODS);
  }

  const counts = { purged: report.purged, failed: report.failed, skipped: report.skipped };

  // A failed deletion stays due and is retried on the next run. A non-2xx answer makes the scheduler alert.
  if (report.failed > 0) {return json(500, { error: "purge_incomplete", ...counts }, METHODS);}

  return json(200, { status: "purge_complete", ...counts }, METHODS);
}

async function handleUserDelete(request: Request, deps: DeletionDeps): Promise<Response> {
  if (!originAllowed(request, true)) {return fail(403, "origin_not_allowed", METHODS);}

  const token = bearerToken(request);
  const user = token ? await deps.verifyUser(token) : null;

  if (!token || !user) {return fail(401, "unauthenticated", METHODS);}

  // Checked before the body and before any side effect: a stale sign-in deletes nothing.
  if (!isRecentAuth(user.lastProofAt, deps.now())) {return fail(403, "reauthentication_required", METHODS);}

  const parsed = await readJson(request);

  if (!parsed.ok) {return bodyFailure(parsed.status, METHODS);}
  if (!isRecord(parsed.value) || parsed.value.confirmation !== CONFIRMATION) {
    return fail(400, "confirmation_required", METHODS);
  }

  const outcome = await deps.requestDeletion(token);

  if (!outcome.ok) {return fail(REFUSAL_STATUS[outcome.refusal], outcome.refusal === "failed" ? "delete_failed" : outcome.refusal, METHODS);}

  try {
    await deps.endSessions(token);
    await deps.deleteProviderKey(user.userId);
  } catch {
    return fail(500, "delete_failed", METHODS);
  }

  return json(202, {
    status: "deletion_scheduled",
    deletion_requested_at: outcome.requestedAt.toISOString(),
    purge_after: purgeAfter(outcome.requestedAt).toISOString(),
  }, METHODS);
}
