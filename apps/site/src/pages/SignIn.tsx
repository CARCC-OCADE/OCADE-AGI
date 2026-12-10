import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider";
import { SecondFactorGate } from "../auth/SecondFactorGate";
import { rememberReturnPath } from "../lib/return-path";
import { safeReturnPath } from "../lib/safe-url";
import { supabase } from "../lib/supabase";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignIn() {
  const { ready, session, configured } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const returnPath = safeReturnPath((location.state as { from?: unknown } | null)?.from);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (ready && session) {
    return (
      <SecondFactorGate>
        <Navigate to={returnPath} replace />
      </SecondFactorGate>
    );
  }

  if (!configured || !supabase) {
    return (
      <p role="alert" className="notice">
        Sign-in is unavailable because the site is missing its public Supabase settings.
      </p>
    );
  }

  async function signInWithGoogle() {
    setError(null);
    setBusy(true);
    rememberReturnPath(returnPath);
    const { error: oauthError } = await supabase!.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    setBusy(false);
    if (oauthError) setError("Google sign-in did not start. Check your connection and try again.");
  }

  function checkEmail() {
    const address = email.trim();
    setEmailError(address !== "" && !EMAIL.test(address) ? "Enter an email address like name@example.com." : null);
  }

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const address = email.trim();
    if (!EMAIL.test(address)) {
      setEmailError("Enter an email address like name@example.com.");
      return;
    }
    setError(null);
    setBusy(true);
    let otpError: unknown;
    try {
      ({ error: otpError } = await supabase!.auth.signInWithOtp({ email: address }));
    } catch (thrown) {
      otpError = thrown;
    } finally {
      setBusy(false);
    }
    if (otpError) {
      setError("We could not send a code. Check the address and try again.");
      return;
    }
    navigate("/auth/verify", { state: { email: address, from: returnPath } });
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

      <form onSubmit={sendCode} className="stack" noValidate>
        <label htmlFor="sign-in-email">Email address</label>
        <input
          id="sign-in-email"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (emailError && EMAIL.test(e.target.value.trim())) setEmailError(null);
          }}
          onBlur={checkEmail}
          aria-invalid={emailError ? true : undefined}
          aria-describedby={emailError ? "sign-in-email-error" : undefined}
        />
        {emailError ? (
          <p id="sign-in-email-error" className="field-error">
            {emailError}
          </p>
        ) : null}
        <button type="submit" className="button wide" disabled={busy}>
          Email me a sign-in code
        </button>
      </form>

      {error ? (
        <p role="alert" className="notice">
          {error}
        </p>
      ) : null}
    </section>
  );
}
