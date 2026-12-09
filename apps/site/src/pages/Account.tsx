import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider";
import {
  ACCOUNT_DELETE_CONFIRMATION,
  FUNCTION_ACCOUNT_DELETE,
  type AccountDeleteRequest,
  type AccountDeleteResponse,
} from "../lib/contracts";
import { describeFunctionFailure } from "../lib/function-errors";
import { supabase } from "../lib/supabase";

export function Account() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const confirmed = confirmation === ACCOUNT_DELETE_CONFIRMATION;

  async function signOut() {
    if (!supabase) return;
    setBusy(true);
    // The default scope can fail offline and leave the session in place; fall back to this device only.
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) await supabase.auth.signOut({ scope: "local" });
    setBusy(false);
    navigate("/", { replace: true });
  }

  async function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !confirmed) return;
    setBusy(true);
    setError(null);
    const body: AccountDeleteRequest = { confirmation: ACCOUNT_DELETE_CONFIRMATION };
    const { data, error: invokeError } = await supabase.functions.invoke<AccountDeleteResponse>(
      FUNCTION_ACCOUNT_DELETE,
      { body },
    );
    // Only an explicit { deleted: true } means the user is gone; anything else leaves the session in place.
    if (invokeError || data?.deleted !== true) {
      setBusy(false);
      setError(
        invokeError
          ? describeFunctionFailure("Account deletion", FUNCTION_ACCOUNT_DELETE, invokeError)
          : "Account deletion was not confirmed by the server, so you are still signed in.",
      );
      return;
    }
    // The server has removed the user; drop the local session without a server round trip.
    await supabase.auth.signOut({ scope: "local" });
    navigate("/", { replace: true });
  }

  return (
    <section className="stack-wide">
      <h1>Account</h1>
      <p>
        Signed in as <strong>{session?.user.email ?? "unknown address"}</strong>.
      </p>
      <button type="button" className="button" onClick={signOut} disabled={busy}>
        Sign out
      </button>

      <section className="danger" aria-labelledby="delete-heading">
        <h2 id="delete-heading">Delete account</h2>
        <p>
          This permanently removes your OCADE account, paired computers and stored provider keys. It cannot be
          undone.
        </p>
        <form onSubmit={deleteAccount} className="stack">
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
