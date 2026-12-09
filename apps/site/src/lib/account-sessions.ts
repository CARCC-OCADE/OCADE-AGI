/**
 * Signed-in sessions for the account page, read and revoked through the two RPCs in
 * supabase/migrations/20260902172411_account_session_authority.sql. The client is passed in
 * so tests can use a fake without a network.
 */

import type { AccountSession } from "./contracts";

export const LIST_SESSIONS_RPC = "ocade_list_account_sessions";
export const REVOKE_SESSION_RPC = "ocade_revoke_account_session";

/** The part of supabase-js the session helpers use. */
export interface SessionRpcClient {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export class SessionRpcError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionRpcError";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function asSession(row: unknown): AccountSession | null {
  if (typeof row !== "object" || row === null) return null;
  const candidate = row as Partial<AccountSession>;
  if (typeof candidate.session_id !== "string" || !UUID.test(candidate.session_id)) return null;
  if (typeof candidate.created_at !== "string") return null;
  return {
    session_id: candidate.session_id,
    created_at: candidate.created_at,
    last_seen_at: candidate.last_seen_at ?? null,
    expires_at: candidate.expires_at ?? null,
    assurance: candidate.assurance ?? null,
    user_agent: candidate.user_agent ?? null,
    ip_address: candidate.ip_address ?? null,
  };
}

/** Sessions for one user, newest activity first, as the RPC orders them. */
export async function listAccountSessions(client: SessionRpcClient, userId: string): Promise<AccountSession[]> {
  const { data, error } = await client.rpc(LIST_SESSIONS_RPC, { p_user_id: userId });
  if (error) throw new SessionRpcError(error.message);
  if (!Array.isArray(data)) throw new SessionRpcError("The session list came back in an unexpected shape.");
  return data.map(asSession).filter((session): session is AccountSession => session !== null);
}

/**
 * Revokes one session. The RPC returns how many rows it removed: 0 means the session had
 * already ended or belongs to another account, so the page shows it as gone either way.
 */
export async function revokeAccountSession(client: SessionRpcClient, userId: string, sessionId: string): Promise<number> {
  if (!UUID.test(sessionId)) throw new SessionRpcError("That session id is not valid.");
  const { data, error } = await client.rpc(REVOKE_SESSION_RPC, { p_user_id: userId, p_session_id: sessionId });
  if (error) throw new SessionRpcError(error.message);
  return typeof data === "number" ? data : 0;
}

/**
 * The session id carried in an access token's `session_id` claim, so the page can mark
 * "this device". The payload is decoded only to label the list; it is never trusted for
 * an authorization decision, and the server re-checks every revoke.
 */
export function sessionIdFromAccessToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const json = atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"));
    const claim = (JSON.parse(json) as { session_id?: unknown }).session_id;
    return typeof claim === "string" && UUID.test(claim) ? claim : null;
  } catch {
    return null;
  }
}
