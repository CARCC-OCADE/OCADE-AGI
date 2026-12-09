import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../auth/AuthProvider";
import {
  listAccountSessions,
  revokeAccountSession,
  sessionIdFromAccessToken,
} from "../lib/account-sessions";
import { rememberDeletionNotice } from "../lib/deletion-notice";
import { ACCOUNT_DELETE_CONFIRMATION, type AccountSession } from "../lib/contracts";
import { edgeTargetFrom, EdgeError } from "../lib/edge";
import { deleteAccount } from "../lib/edge-api";
import { isOnSiteOrigin } from "../lib/origin";
import { supabase, supabaseConfig } from "../lib/supabase";

/** Recovery text for each refusal the delete route can return. Never blames the user. */
function describeDeleteFailure(err: unknown): string {
  const code = err instanceof EdgeError ? err.code : "";
  switch (code) {
    case "second_factor_required":
    case "reauthentication_required":
      return "Confirm it is you before deleting. Sign out, sign in again, then retry. Your account is unchanged.";
    case "authentication_required":
    case "unauthenticated":
      return "Your session has ended. Sign in again, then retry. Your account is unchanged.";
    case "origin_not_allowed":
      return "Account deletion works only from ocade.in. Open OCADE there, then retry.";
    default:
      return "We could not schedule the deletion. Your account is unchanged. Try again in a few minutes.";
  }
}

/** Groups long lists: show this many rows, then reveal the rest on request (Miller's law). */
const VISIBLE_SESSIONS = 7;

function describeAgent(userAgent: string | null): string {
  if (!userAgent) return "Unknown browser";
  return userAgent.length > 80 ? `${userAgent.slice(0, 79)}…` : userAgent;
}

function formatWhen(iso: string | null): string {
  if (!iso) return "unknown";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "unknown" : date.toLocaleString();
}

export function Account() {
  const { session, endSession } = useAuth();
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sessions, setSessions] = useState<AccountSession[] | null>(null);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const confirmed = confirmation === ACCOUNT_DELETE_CONFIRMATION;
  const currentSessionId = session ? sessionIdFromAccessToken(session.access_token) : null;

  useEffect(() => {
    if (!supabase || !session) return;
    let cancelled = false;
    setSessionsError(null);
    listAccountSessions(supabase, session.user.id)
      .then((rows) => {
        if (!cancelled) setSessions(rows);
      })
      .catch(() => {
        if (!cancelled) setSessionsError("We could not load your sessions. Try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [session, reloadKey]);

  async function revoke(sessionId: string) {
    if (!supabase || !session) return;
    setRevokingId(sessionId);
    setSessionsError(null);
    try {
      await revokeAccountSession(supabase, session.user.id, sessionId);
      setReloadKey((key) => key + 1);
    } catch {
      setSessionsError("That session could not be signed out. Check your connection, then try again.");
    } finally {
      setRevokingId(null);
    }
  }

  async function onDeleteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabaseConfig || !session || !confirmed || !isOnSiteOrigin(window.location.origin)) return;
    setBusy(true);
    setError(null);
    try {
      const scheduled = await deleteAccount(edgeTargetFrom(supabaseConfig), session.access_token);
      // Deletion is scheduled, not finished: the server keeps the account for the grace period.
      rememberDeletionNotice(scheduled.purgeAfter);
    } catch (deleteError) {
      setBusy(false);
      setError(describeDeleteFailure(deleteError));
      return;
    }
    await endSession();
  }

  const rows = sessions ?? [];
  const otherCount = rows.filter((row) => row.session_id !== currentSessionId).length;
  const visibleRows = showAll ? rows : rows.slice(0, VISIBLE_SESSIONS);

  return (
    <section className="stack-wide">
      <h1>Account</h1>
      <p>
        Signed in as <strong>{session?.user.email ?? "unknown address"}</strong>.
      </p>
      <div className="actions">
        <button type="button" className="button" onClick={() => void endSession()} disabled={busy}>
          Sign out
        </button>
      </div>

      <section aria-labelledby="sessions-heading">
        <h2 id="sessions-heading">Signed-in sessions</h2>
        <p className="hint">Each session is a browser or device where this account is signed in.</p>
        {sessions === null ? (
          sessionsError ? null : <p role="status">Loading sessions...</p>
        ) : (
          <>
            {otherCount === 0 ? (
              <p>Only this device is signed in. Sessions on other browsers and devices appear here.</p>
            ) : null}
            <ul className="session-list">
              {visibleRows.map((row) => {
                const isCurrent = row.session_id === currentSessionId;
                const agent = describeAgent(row.user_agent);
                return (
                  <li key={row.session_id} className="session-row">
                    <div>
                      <strong>{agent}</strong>
                      {isCurrent ? <span className="badge">This device</span> : null}
                      <div className="hint">
                        Signed in {formatWhen(row.created_at)}. Last active {formatWhen(row.last_seen_at)}.
                      </div>
                    </div>
                    {isCurrent ? null : (
                      <button
                        type="button"
                        className="button"
                        onClick={() => void revoke(row.session_id)}
                        disabled={revokingId !== null}
                        aria-label={`End session on ${agent}`}
                      >
                        End session
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {!showAll && rows.length > VISIBLE_SESSIONS ? (
              <button type="button" className="button" onClick={() => setShowAll(true)}>
                Show all {rows.length} sessions
              </button>
            ) : null}
          </>
        )}
        {sessionsError ? (
          <p role="alert" className="notice">
            {sessionsError}{" "}
            <button type="button" className="button" onClick={() => setReloadKey((key) => key + 1)}>
              Try again
            </button>
          </p>
        ) : null}
      </section>

      <section className="danger" aria-labelledby="delete-heading">
        <h2 id="delete-heading">Delete account</h2>
        <p>
          This permanently removes your OCADE account, paired computers and stored provider keys. It cannot be
          undone.
        </p>
        <form onSubmit={onDeleteSubmit} className="stack">
          <label htmlFor="delete-confirm">Type {ACCOUNT_DELETE_CONFIRMATION} to confirm</label>
          <input
            id="delete-confirm"
            name="confirmation"
            type="text"
            autoComplete="off"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
          />
          <button type="submit" className="button danger-button" disabled={!confirmed || busy}>
            Delete my account
          </button>
        </form>
        {error ? (
          <p role="alert" className="notice">
            {error}
          </p>
        ) : null}
      </section>
    </section>
  );
}
