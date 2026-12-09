import { useState, type FormEvent } from "react";
import { Navigate, useLocation } from "react-router";
import { useAuth } from "../auth/AuthProvider";
import { safeReturnPath } from "../lib/safe-url";
import { supabase } from "../lib/supabase";

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong. Try again.";
}

export function SignIn() {
  const { ready, session, configured } = useAuth();
  const location = useLocation();
  const returnPath = safeReturnPath((location.state as { from?: unknown } | null)?.from);
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (ready && session) return <Navigate to={returnPath} replace />;

  if (!configured || !supabase) {
    return (
      <p role="alert" className="notice">
        Sign-in is unavailable because the site is missing its public Supabase settings.
      </p>
    );
  }

  const origin = window.location.origin;

  async function signInWithGoogle() {
    setError(null);
    setBusy(true);
    const { error: oauthError } = await supabase!.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${origin}${returnPath}` },
    });
    setBusy(false);
    if (oauthError) setError(messageOf(oauthError));
  }

  async function sendMagicLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const address = email.trim();
    if (!address) {
      setError("Enter the email address you use with OCADE.");
      return;
    }
    setError(null);
    setBusy(true);
    const { error: otpError } = await supabase!.auth.signInWithOtp({
      email: address,
      options: { emailRedirectTo: `${origin}${returnPath}` },
    });
    setBusy(false);
    if (otpError) {
      setError(messageOf(otpError));
      return;
    }
    setStatus("Check your inbox for a sign-in link. It opens this site.");
  }

  return (
    <section className="narrow">
      <h1>Sign in</h1>
      <button type="button" className="button primary wide" onClick={signInWithGoogle} disabled={busy}>
        Continue with Google
      </button>

      <div className="divider" role="separator">
        or
      </div>

      <form onSubmit={sendMagicLink} className="stack">
        <label htmlFor="sign-in-email">Email address</label>
        <input
          id="sign-in-email"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <button type="submit" className="button wide" disabled={busy}>
          Email me a sign-in link
        </button>
      </form>

      {status ? <p role="status">{status}</p> : null}
      {error ? (
        <p role="alert" className="notice">
          {error}
        </p>
      ) : null}
    </section>
  );
}
