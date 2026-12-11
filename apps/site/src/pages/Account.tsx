import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider";
import { LoadingState, useLoadingStage } from "../components/Loading";
import { Dialog } from "../components/Dialog";
import {
  listAccountSessions,
  revokeAccountSession,
  sessionIdFromAccessToken,
} from "../lib/account-sessions";
import { rememberDeletionNotice } from "../lib/deletion-notice";
import { ACCOUNT_DELETE_CONFIRMATION, type AccountSession } from "../lib/contracts";
import { edgeTargetFrom, EdgeError } from "../lib/edge";
import { deleteAccount } from "../lib/edge-api";
import { firstGroup } from "../lib/grouping";
import { isOnSiteOrigin } from "../lib/origin";
import { supabase, supabaseConfig } from "../lib/supabase";

/** Refusals that are fixed by signing in again, not by retrying the same request. */
const SIGN_IN_AGAIN_CODES = new Set([
  "second_factor_required",
  "reauthentication_required",
  "authentication_required",
  "unauthenticated",
]);

function needsSignInAgain(err: unknown): boolean {
  return err instanceof EdgeError && SIGN_IN_AGAIN_CODES.has(err.code);
}

/** Recovery text for each refusal the delete route can return. Never blames the user. */
function describeDeleteFailure(err: unknown): string {
  const code = err instanceof EdgeError ? err.code : "";
  switch (code) {
    case "second_factor_required":
    case "reauthentication_required":
      return "Confirm it is you before deleting. Sign in again, then retry. Your account is unchanged.";
    case "authentication_required":
    case "unauthenticated":
      return "Your session has ended. Sign in again, then retry. Your account is unchanged.";
    case "origin_not_allowed":
      return "Account deletion works only from ocade.in. Open OCADE there, then retry.";
    default:
      return "We could not schedule the deletion. Your account is unchanged. Try again in a few minutes.";
  }
}

function describeAgent(userAgent: string | null): string {
  if (!userAgent) return "Unknown browser";
  return userAgent.length > 80 ? `${userAgent.slice(0, 79)}…` : userAgent;
}

function formatWhen(iso: string | null): string {
  if (!iso) return "unknown";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "unknown" : date.toLocaleString();
}

export const SESSIONS_UNAVAILABLE =
  "Other signed-in sessions are not shown right now. You are still signed in on this device.";

export function Account() {
  const { session, endSession } = useAuth();
  const navigate = useNavigate();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signInAgain, setSignInAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sessions, setSessions] = useState<AccountSession[] | null>(null);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const confirmed = confirmation === ACCOUNT_DELETE_CONFIRMATION;
  const currentSessionId = session ? sessionIdFromAccessToken(session.access_token) : null;
  const sessionsStage = useLoadingStage(sessions === null && sessionsError === null);

  useEffect(() => {
    if (!supabase || !session) return;
    let cancelled = false;
    setSessionsError(null);
    listAccountSessions(supabase, session.user.id)
      .then((rows) => {
        if (!cancelled) setSessions(rows);
      })
      .catch(() => {
        if (!cancelled) setSessionsError(SESSIONS_UNAVAILABLE);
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
      setSessionsError("That session was not signed out. Check your connection, then try again.");
    } finally {
      setRevokingId(null);
    }
  }

  function checkConfirmation() {
    setConfirmationError(
      confirmation !== "" && !confirmed ? `Type ${ACCOUNT_DELETE_CONFIRMATION} in capitals to continue.` : null,
    );
  }

  function closeDelete() {
    setDeleteOpen(false);
    setConfirmation("");
    setConfirmationError(null);
    setError(null);
    setSignInAgain(false);
  }

  async function onDeleteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabaseConfig || !session || !confirmed || !isOnSiteOrigin(window.location.origin)) return;
    setBusy(true);
    setError(null);
    setSignInAgain(false);
    try {
      const scheduled = await deleteAccount(edgeTargetFrom(supabaseConfig), session.access_token);
      // Deletion is scheduled, not finished: the server keeps the account for the grace period.
      rememberDeletionNotice(scheduled.purgeAfter);
    } catch (deleteError) {
      setBusy(false);
      setError(describeDeleteFailure(deleteError));
      setSignInAgain(needsSignInAgain(deleteError));
      return;
    }
    // The home page shows the scheduled-deletion notice once the session is gone.
    await endSession();
  }

  /**
   * Signs out, then sends the user to sign-in with a way back here. This does not use
   * endSession: a deliberate end sends the guard to the home page, not to sign-in.
   */
  async function onSignInAgain() {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) await supabase.auth.signOut({ scope: "local" });
    navigate("/auth", { replace: true, state: { from: "/account-settings" } });
  }

  const rows = sessions ?? [];
  const visibleRows = firstGroup(rows, showAll);
  const otherCount = rows.filter((row) => row.session_id !== currentSessionId).length;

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

      <p>
        <Link to="/security">Two-step sign-in</Link>
      </p>

      <section aria-labelledby="sessions-heading">
        <h2 id="sessions-heading">Signed-in sessions</h2>
        <p className="hint">Each session is a browser or device where this account is signed in.</p>
        <LoadingState stage={sessionsStage} label="Loading sessions..." />
        {sessions !== null ? (
          <>
            {otherCount === 0 ? (
              <p className="empty">Only this device is signed in. Sessions on other browsers and devices appear here.</p>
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
            {!showAll && rows.length > visibleRows.length ? (
              <div>
                <button type="button" className="button" onClick={() => setShowAll(true)}>
                  Show all {rows.length} sessions
                </button>
              </div>
            ) : null}
          </>
        ) : null}
        {sessionsError ? (
          <p role={sessionsError === SESSIONS_UNAVAILABLE ? "status" : "alert"} className="notice">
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
          Deleting removes your OCADE account, paired computers and stored provider keys after a short grace period.
          It cannot be undone once the grace period ends.
        </p>
        <div>
          <button type="button" className="button danger-button" onClick={() => setDeleteOpen(true)}>
            Delete account
          </button>
        </div>
      </section>

      <Dialog open={deleteOpen} title="Delete your account?" onClose={closeDelete}>
        <p>This schedules the deletion of your account, paired computers and stored provider keys.</p>
        <form onSubmit={onDeleteSubmit} className="stack" noValidate>
          <label htmlFor="delete-confirm">Type {ACCOUNT_DELETE_CONFIRMATION} to confirm</label>
          <input
            id="delete-confirm"
            name="confirmation"
            type="text"
            autoComplete="off"
            value={confirmation}
            onChange={(e) => {
              setConfirmation(e.target.value);
              if (confirmationError && e.target.value === ACCOUNT_DELETE_CONFIRMATION) setConfirmationError(null);
            }}
            onBlur={checkConfirmation}
            aria-invalid={confirmationError ? true : undefined}
            aria-describedby={confirmationError ? "delete-confirm-error" : undefined}
          />
          {confirmationError ? (
            <p id="delete-confirm-error" className="field-error">
              {confirmationError}
            </p>
          ) : null}
          <div className="actions">
            <button type="submit" className="button danger-button" disabled={!confirmed || busy}>
              Delete my account
            </button>
            <button type="button" className="button" onClick={closeDelete}>
              Cancel
            </button>
          </div>
        </form>
        {error ? (
          <p role="alert" className="notice">
            {error}
          </p>
        ) : null}
        {signInAgain ? (
          <div className="actions">
            <button type="button" className="button primary" onClick={() => void onSignInAgain()}>
              Sign in again
            </button>
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}
