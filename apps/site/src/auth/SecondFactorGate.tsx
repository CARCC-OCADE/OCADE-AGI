import { useState, type FormEvent, type ReactNode } from "react";
import { supabase } from "../lib/supabase";
import { useAuth, useSecondFactor } from "./AuthProvider";

const CODE = /^\d{6}$/;

/** Recovery text for a failed TOTP code. Names the next step and never blames the person. */
function describeTotpFailure(status: number | undefined): string {
  if (status === 429) return "Too many attempts for now. Wait a minute, then enter the code your app shows next.";
  return "That code did not work. Enter the code your authenticator app shows now, then try again.";
}

function TotpChallenge({ factorId }: { factorId: string }) {
  const { endSession } = useAuth();
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function checkCode() {
    setCodeError(code !== "" && !CODE.test(code) ? "Enter all six digits from your authenticator app." : null);
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!CODE.test(code)) {
      setCodeError("Enter all six digits from your authenticator app.");
      return;
    }
    setError(null);
    setBusy(true);
    const { data: challenge, error: challengeError } = await supabase!.auth.mfa.challenge({ factorId });
    if (challengeError) {
      setBusy(false);
      setError("We could not start the check. Wait a moment, then try again.");
      return;
    }
    const { error: verifyError } = await supabase!.auth.mfa.verify({ factorId, challengeId: challenge.id, code });
    setBusy(false);
    if (verifyError) {
      setError(describeTotpFailure((verifyError as { status?: number }).status));
    }
    // On success supabase-js emits MFA_CHALLENGE_VERIFIED, and the provider opens the gate.
  }

  return (
    <section className="narrow">
      <h1>Confirm it is you</h1>
      <p>Enter the six-digit code from your authenticator app to finish signing in.</p>

      <form onSubmit={verify} className="stack" noValidate>
        <label htmlFor="mfa-code">Authenticator code</label>
        <input
          id="mfa-code"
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
          aria-describedby={codeError ? "mfa-code-error" : undefined}
        />
        {codeError ? (
          <p id="mfa-code-error" className="field-error">
            {codeError}
          </p>
        ) : null}
        <button type="submit" className="button primary wide" disabled={busy}>
          Verify and continue
        </button>
      </form>

      <div className="actions">
        <button type="button" className="button" onClick={() => void endSession()}>
          Sign out
        </button>
      </div>

      {error ? (
        <p role="alert" className="notice">
          {error}
        </p>
      ) : null}
    </section>
  );
}

/**
 * Holds protected content until a signed-in session that owes a TOTP code has passed it.
 * Wraps the guard's children and sign-in redirects, so every entry point shares one step.
 */
export function SecondFactorGate({ children }: { children: ReactNode }) {
  const { state, retry } = useSecondFactor();
  const { endSession } = useAuth();

  if (state.status === "checking") return <p role="status">Checking your sign-in...</p>;
  if (state.status === "challenge") return <TotpChallenge factorId={state.factorId} />;
  if (state.status === "error") {
    return (
      <section className="narrow">
        <h1>We could not check your sign-in</h1>
        <p role="alert" className="notice">
          Try again. If it keeps failing, sign out and sign in again.
        </p>
        <div className="actions">
          <button type="button" className="button primary" onClick={retry}>
            Try again
          </button>
          <button type="button" className="button" onClick={() => void endSession()}>
            Sign out
          </button>
        </div>
      </section>
    );
  }
  return <>{children}</>;
}
