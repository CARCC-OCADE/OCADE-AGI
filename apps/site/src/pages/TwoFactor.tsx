import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { LoadingState, useLoadingStage } from "../components/Loading";
import { supabase } from "../lib/supabase";
import {
  abandonEnrolment,
  confirmEnrolment,
  isSixDigits,
  listTotp,
  removeTotp,
  startEnrolment,
  CODE_SHAPE_MESSAGE,
  type TotpEnrolment,
  type TotpFactor,
} from "../lib/two-factor";

function message(err: unknown): string {
  return err instanceof Error ? err.message : "We could not complete that. Try again in a moment.";
}

export function TwoFactor() {
  const [factors, setFactors] = useState<TotpFactor[] | null>(null);
  const [enrolment, setEnrolment] = useState<TotpEnrolment | null>(null);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stage = useLoadingStage(factors === null);

  const refresh = useCallback(async () => {
    if (!supabase) return;
    try {
      setFactors(await listTotp(supabase));
    } catch (err) {
      setFactors([]);
      setError(message(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function begin() {
    if (!supabase) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setEnrolment(await startEnrolment(supabase));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (supabase && enrolment) await abandonEnrolment(supabase, enrolment.factorId);
    setEnrolment(null);
    setCode("");
    setCodeError(null);
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !enrolment) return;
    if (!isSixDigits(code)) {
      setCodeError(CODE_SHAPE_MESSAGE);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await confirmEnrolment(supabase, enrolment.factorId, code);
      setEnrolment(null);
      setCode("");
      setCodeError(null);
      setNotice("Two-step sign-in is on. You will be asked for a code each time you sign in.");
      await refresh();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(factorId: string) {
    if (!supabase) return;
    setBusy(true);
    setError(null);
    try {
      await removeTotp(supabase, factorId);
      setConfirmRemove(null);
      setNotice("Two-step sign-in is off for this authenticator.");
      await refresh();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  const enrolled = factors ?? [];

  return (
    <section className="stack-wide">
      <h1>Two-step sign-in</h1>
      <p>Use an authenticator app to protect your account with a six-digit code.</p>
      <p>
        <Link to="/account-settings">Back to account</Link>
      </p>

      <LoadingState stage={stage} label="Loading..." />

      {notice ? (
        <p role="status" className="notice">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="notice">
          {error}
        </p>
      ) : null}

      {factors !== null && enrolled.length > 0 ? (
        <section aria-labelledby="factors-heading">
          <h2 id="factors-heading">Your authenticators</h2>
          <ul>
            {enrolled.map((factor) => (
              <li key={factor.id}>
                {factor.friendlyName ?? "Authenticator app"}{" "}
                {confirmRemove === factor.id ? (
                  <span className="actions">
                    <button type="button" className="button danger-button" disabled={busy} onClick={() => void remove(factor.id)}>
                      Remove authenticator
                    </button>
                    <button type="button" className="button" onClick={() => setConfirmRemove(null)}>
                      Keep it
                    </button>
                  </span>
                ) : (
                  <button type="button" className="button" onClick={() => setConfirmRemove(factor.id)}>
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {factors !== null && enrolled.length === 0 && !enrolment ? (
        <div className="actions">
          <button type="button" className="button primary" disabled={busy} onClick={() => void begin()}>
            Set up authenticator
          </button>
        </div>
      ) : null}

      {enrolment ? (
        <section aria-labelledby="enrol-heading">
          <h2 id="enrol-heading">Scan, then confirm</h2>
          <p>Scan this code with your authenticator app. If you cannot scan, type the key into the app.</p>
          <img src={enrolment.qrCode} alt="QR code for your authenticator app" width={200} height={200} />
          <p>
            Key: <code>{enrolment.secret}</code>
          </p>
          <form onSubmit={verify} className="stack" noValidate>
            <label htmlFor="enrol-code">Authenticator code</label>
            <input
              id="enrol-code"
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))}
              aria-invalid={codeError ? true : undefined}
              aria-describedby={codeError ? "enrol-code-error" : undefined}
            />
            {codeError ? (
              <p id="enrol-code-error" className="field-error">
                {codeError}
              </p>
            ) : null}
            <div className="actions">
              <button type="submit" className="button primary" disabled={busy}>
                Verify and turn on
              </button>
              <button type="button" className="button" disabled={busy} onClick={() => void cancel()}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : null}
    </section>
  );
}
