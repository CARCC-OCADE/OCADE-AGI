/**
 * ocade-account-delete request handler. POST only, from the site origin, with the user's JWT.
 *
 * Order: method, origin, JWT, confirmation, then the request step (recent second factor, mark for
 * deletion, revoke devices). After that the handler ends sessions and deletes provider keys. Each
 * step is idempotent, so a retry after a 500 repeats them safely. The auth user is removed only by
 * the purge job, after the grace period.
 */
import { bearerToken, bodyFailure, fail, isRecord, json, originAllowed, preflight, readJson } from "../_shared/http.ts";
import { purgeAfter, type Refusal } from "./state.ts";

const METHODS = "POST, OPTIONS";
export const CONFIRMATION = "DELETE";

export type RequestOutcome =
  | { readonly ok: true; readonly requestedAt: Date }
  | { readonly ok: false; readonly refusal: Refusal };

export interface DeletionDeps {
  /** The user id behind a valid access token, or null. The id is never taken from the body. */
  verifyUser(token: string): Promise<{ readonly userId: string } | null>;
  /** Runs the request function as the user, so the second-factor gate sees their session. */
  requestDeletion(token: string): Promise<RequestOutcome>;
  /** Signs the user out everywhere, using the service role and the user's own token. */
  endSessions(token: string): Promise<void>;
  deleteProviderKey(userId: string): Promise<void>;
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
  if (!originAllowed(request, true)) {return fail(403, "origin_not_allowed", METHODS);}

  const token = bearerToken(request);
  const user = token ? await deps.verifyUser(token) : null;

  if (!token || !user) {return fail(401, "unauthenticated", METHODS);}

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
