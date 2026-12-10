import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { useAuth } from "../auth/AuthProvider";
import { SecondFactorGate } from "../auth/SecondFactorGate";
import { safeReturnPath } from "../lib/safe-url";
import { supabase } from "../lib/supabase";

const CODE = /^\d{6}$/;
const RESEND_SECONDS = 30;

interface VerifyState {
  email: string;
  from: string;
}

function stateOf(value: unknown): VerifyState | null {
  const candidate = value as { email?: unknown; from?: unknown } | null;
  if (typeof candidate?.email !== "string" || candidate.email === "") return null;
  return { email: candidate.email, from: safeReturnPath(candidate.from) };
}

/** Recovery text for a failed code. Never blames the person who typed it. */
function describeCodeFailure(status: number | undefined): string {
  if (status === 0) return "We could not check your code. Check your connection and try again.";
  if (status === 429) return "Too many attempts for now. Wait a minute, then enter the newest code.";
  return "That code did not work. Codes expire after a few minutes. Send a new code and try again.";
}

export function VerifyCode() {
  const { ready, session, configured } = useAuth();
  const location = useLocation();
  const verifyState = stateOf(location.state);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The code was just sent when this page opens, so the resend wait starts now.
  const [cooldown, setCooldown] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  if (ready && session) {
    return (
      <SecondFactorGate>
        <Navigate to={verifyState?.from ?? "/account-settings"} replace />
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

  if (!verifyState) {
    return (
      <section className="narrow">
        <h1>Enter your code</h1>
        <p>To get a code, first enter your email address.</p>
        <Link className="button primary" to="/auth">
          Enter email address
        </Link>
      </section>
    );
  }
  const { email } = verifyState;

  function checkCode() {
    setCodeError(code !== "" && !CODE.test(code) ? "Enter all six digits from the email." : null);
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!CODE.test(code)) {
      setCodeError("Enter all six digits from the email.");
      return;
    }
    setError(null);
    setStatus(null);
    setBusy(true);
    let verifyError: { status?: number } | null;
    try {
      ({ error: verifyError } = await supabase!.auth.verifyOtp({ email, token: code, type: "email" }));
    } catch {
      verifyError = { status: 0 };
    } finally {
      setBusy(false);
    }
    if (verifyError) {
      setError(describeCodeFailure(verifyError.status));
    }
    // On success the auth listener publishes the session and the guard above navigates on.
  }

  async function resend() {
    setError(null);
    setStatus(null);
    setBusy(true);
    let otpError: unknown;
    try {
      ({ error: otpError } = await supabase!.auth.signInWithOtp({ email }));
    } catch (thrown) {
      otpError = thrown;
    } finally {
      setBusy(false);
    }
    if (otpError) {
      setError("We could not send a new code. Wait a moment, then try again.");
      return;
    }
    setStatus("We sent a new code to your email.");
    setCooldown(RESEND_SECONDS);
  }

  return (
    <section className="narrow">
      <h1>Enter your code</h1>
      <p>
        We sent a six-digit code to <strong>{email}</strong>. You can also open the sign-in link in that email.
      </p>

      <form onSubmit={verify} className="stack" noValidate>
        <label htmlFor="otp-code">Six-digit code</label>
        <input
          id="otp-code"
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replace(/\s/g, ""));
            if (codeError && CODE.test(e.target.value.replace(/\s/g, ""))) setCodeError(null);
          }}
          onBlur={checkCode}
          aria-invalid={codeError ? true : undefined}
          aria-describedby={codeError ? "otp-code-error" : undefined}
        />
        {codeError ? (
          <p id="otp-code-error" className="field-error">
            {codeError}
          </p>
        ) : null}
        <button type="submit" className="button primary wide" disabled={busy}>
          Verify code
        </button>
      </form>

      <div className="actions">
        <button type="button" className="button" onClick={resend} disabled={busy || cooldown > 0}>
          {cooldown > 0 ? `Send a new code in ${cooldown} s` : "Send a new code"}
        </button>
        <Link to="/auth">Use a different email</Link>
      </div>

      {status ? <p role="status">{status}</p> : null}
      {error ? (
        <p role="alert" className="notice">
          {error}
        </p>
      ) : null}
    </section>
  );
}
