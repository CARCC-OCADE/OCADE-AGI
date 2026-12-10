import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";
import { useAuth } from "../auth/AuthProvider";
import { PASSWORD_MIN_LENGTH, passwordProblem } from "../lib/password";
import { supabase } from "../lib/supabase";

/**
 * Password reset has two pages. /reset-password asks for the address and emails a link.
 * The link opens /reset-password/update, which is the redirect target, so the page can
 * tell a recovery visit from a plain request without reading the auth event.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REQUEST_PATH = "/reset-password";
const UPDATE_PATH = "/reset-password/update";

function NotConfigured() {
  return (
    <p role="alert" className="notice">
      Password reset is unavailable because the site is missing its public Supabase settings.
    </p>
  );
}

/** Recovery text for a failed request. None of it says whether the address has an account. */
function describeRequestFailure(err: unknown): string {
  const status = (err as { status?: unknown } | null)?.status;
  if (status === 429) return "Too many reset requests for now. Wait a minute, then try again.";
  return "We could not send the reset link. Check your connection and try again.";
}

/** Whether a link Supabase rejected (expired, already used, or malformed) left an error in the URL. */
function linkCarriesError(search: string, hash: string): boolean {
  const params = new URLSearchParams(`${search.replace(/^\?/, "")}&${hash.replace(/^#/, "")}`);
  return params.has("error") || params.has("error_code");
}

interface FailureShape {
  name?: unknown;
  code?: unknown;
  status?: unknown;
}

type UpdateFailure = "expired" | string;

/** Maps a failed updateUser call to the link-expired state or to a message the form can show. */
function describeUpdateFailure(err: unknown): UpdateFailure {
  const failure = (err ?? {}) as FailureShape;
  if (failure.name === "AuthSessionMissingError" || failure.status === 401 || failure.status === 403) return "expired";
  if (failure.code === "weak_password") return "That password is too weak. Use a longer one that is harder to guess.";
  if (failure.code === "same_password") return "Choose a new password that is different from your current one.";
  return "We could not save your password. It is unchanged. Try again.";
}

export function ResetPasswordRequest() {
  const { configured } = useAuth();
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!configured || !supabase) return <NotConfigured />;

  function checkEmail() {
    const address = email.trim();
    setEmailError(address !== "" && !EMAIL.test(address) ? "Enter an email address like name@example.com." : null);
  }

  async function sendLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const address = email.trim();
    if (!EMAIL.test(address)) {
      setEmailError("Enter an email address like name@example.com.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const { error: resetError } = await supabase!.auth.resetPasswordForEmail(address, {
        redirectTo: `${window.location.origin}${UPDATE_PATH}`,
      });
      if (resetError) {
        setError(describeRequestFailure(resetError));
        return;
      }
      setSentTo(address);
    } catch (thrown) {
      setError(describeRequestFailure(thrown));
    } finally {
      setBusy(false);
    }
  }

  if (sentTo !== null) {
    return (
      <section className="narrow">
        <h1>Check your email</h1>
        <p role="status">
          If an account exists for <strong>{sentTo}</strong>, we sent a link to reset its password.
        </p>
        <p>The link works once and only in the browser where you requested it. Open it there.</p>
        <Link className="button" to="/auth">
          Back to sign in
        </Link>
      </section>
    );
  }

  return (
    <section className="narrow">
      <h1>Reset your password</h1>
      <p>Enter the email address for your account. We will send a link to choose a new password.</p>

      <form onSubmit={sendLink} className="stack" noValidate>
        <label htmlFor="reset-email">Email address</label>
        <input
          id="reset-email"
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
          aria-describedby={emailError ? "reset-email-error" : undefined}
        />
        {emailError ? (
          <p id="reset-email-error" className="field-error">
            {emailError}
          </p>
        ) : null}
        <button type="submit" className="button primary wide" disabled={busy}>
          Send reset link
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

export function ResetPasswordUpdate() {
  const { ready, session, configured } = useAuth();
  const location = useLocation();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkUsable, setLinkUsable] = useState(true);
  const [saved, setSaved] = useState(false);

  if (!configured || !supabase) return <NotConfigured />;

  if (saved) {
    return (
      <section className="narrow">
        <h1>Password updated</h1>
        <p role="status">Your new password is saved. You stay signed in on this browser.</p>
        <Link className="button primary" to="/account-settings">
          Go to your account
        </Link>
      </section>
    );
  }

  // The link was rejected by Supabase, or it has already been used. There is no session to update.
  const expired = !linkUsable || linkCarriesError(location.search, location.hash) || (ready && !session);
  if (expired) {
    return (
      <section className="narrow">
        <h1>This reset link is no longer valid</h1>
        <p>
          The link may have expired or already been used. Links work once, and only in the browser where they were
          requested.
        </p>
        <Link className="button primary" to={REQUEST_PATH}>
          Request a new link
        </Link>
      </section>
    );
  }

  if (!ready) return <p role="status">Checking your link...</p>;

  function checkPassword() {
    const problem = password === "" ? null : passwordProblem(password);
    setPasswordError(problem);
  }

  function checkConfirmation() {
    setConfirmationError(confirmation !== "" && confirmation !== password ? "The two passwords do not match." : null);
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = passwordProblem(password);
    const mismatch = confirmation !== password ? "The two passwords do not match." : null;
    setPasswordError(problem);
    setConfirmationError(mismatch);
    if (problem || mismatch) return;

    setError(null);
    setBusy(true);
    try {
      const { error: updateError } = await supabase!.auth.updateUser({ password });
      if (updateError) {
        const outcome = describeUpdateFailure(updateError);
        if (outcome === "expired") setLinkUsable(false);
        else setError(outcome);
        return;
      }
      setSaved(true);
    } catch (thrown) {
      setError(describeUpdateFailure(thrown));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="narrow">
      <h1>Choose a new password</h1>
      <form onSubmit={savePassword} className="stack" noValidate>
        <label htmlFor="new-password">New password</label>
        <p id="new-password-hint" className="hint">
          At least {PASSWORD_MIN_LENGTH} characters.
        </p>
        <input
          id="new-password"
          name="password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (passwordError && passwordProblem(e.target.value) === null) setPasswordError(null);
          }}
          onBlur={checkPassword}
          aria-invalid={passwordError ? true : undefined}
          aria-describedby={passwordError ? "new-password-hint new-password-error" : "new-password-hint"}
        />
        {passwordError ? (
          <p id="new-password-error" className="field-error">
            {passwordError}
          </p>
        ) : null}

        <label htmlFor="confirm-password">Confirm new password</label>
        <input
          id="confirm-password"
          name="confirmation"
          type="password"
          autoComplete="new-password"
          value={confirmation}
          onChange={(e) => {
            setConfirmation(e.target.value);
            if (confirmationError && e.target.value === password) setConfirmationError(null);
          }}
          onBlur={checkConfirmation}
          aria-invalid={confirmationError ? true : undefined}
          aria-describedby={confirmationError ? "confirm-password-error" : undefined}
        />
        {confirmationError ? (
          <p id="confirm-password-error" className="field-error">
            {confirmationError}
          </p>
        ) : null}

        <button type="submit" className="button primary wide" disabled={busy}>
          Save new password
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
