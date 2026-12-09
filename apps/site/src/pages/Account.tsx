import { useState, type FormEvent } from "react";
import { useAuth } from "../auth/AuthProvider";
import { rememberDeletionNotice } from "../lib/deletion-notice";
import { ACCOUNT_DELETE_CONFIRMATION } from "../lib/contracts";
import { edgeTargetFrom, EdgeError } from "../lib/edge";
import { deleteAccount } from "../lib/edge-api";
import { isOnSiteOrigin } from "../lib/origin";
import { supabaseConfig } from "../lib/supabase";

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

export function Account() {
  const { session, endSession } = useAuth();
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const confirmed = confirmation === ACCOUNT_DELETE_CONFIRMATION;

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

  return (
    <section className="stack-wide">
      <h1>Account</h1>
      <p>
        Signed in as <strong>{session?.user.email ?? "unknown address"}</strong>.
      </p>
      <button type="button" className="button" onClick={() => void endSession()} disabled={busy}>
        Sign out
      </button>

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
