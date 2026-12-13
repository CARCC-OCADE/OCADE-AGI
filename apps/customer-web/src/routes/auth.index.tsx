/**
 * Sign-in page (`/auth`). Reconstructed from `src/routes/auth.index.tsx`
 * (`_ssr/auth.index-CD4xHyMZ.mjs`).
 *
 * THE WAY IN, AND THERE ARE TWO OF THEM: Google, or a six-digit email code. A password
 * sits behind "Use a password instead". A failure never reveals whether an account
 * exists, and never repeats the provider's own text.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { z } from "zod";
import { AuthShell } from "../components/AuthShell";
import { loadSupabaseClient } from "../integrations/supabase/client";
import { getSupabaseBrowserConfiguration } from "../integrations/supabase/configuration";
import { describeOAuthError, readOAuthErrorFromUrl } from "../lib/auth/oauth-errors";
import { fetchAuthProviderAvailability, type AuthProviderAvailability } from "../lib/auth/provider-availability";
import { friendlyOtpError, OTP_SENT_NOTICE } from "../lib/auth/otp";
import { describeWait, loadThrottle, recordFailure, recordSuccess, saveThrottle, secondsUntilAllowed } from "../lib/auth/throttle";
import { rememberNext, safeNext } from "../lib/auth/safe-next";

export const Route = createFileRoute("/auth/")({
  validateSearch: z.object({
    next: z.string().optional(),
    message: z.string().optional(),
    error: z.string().optional(),
    error_description: z.string().optional(),
    provider: z.string().optional(),
  }),
  beforeLoad: async ({ search }) => {
    if (typeof window === "undefined") return;
    if (!getSupabaseBrowserConfiguration().configured) return;
    const { data } = await (await loadSupabaseClient()).auth.getSession();
    if (data.session) throw redirect({ to: safeNext(search.next) ?? "/" });
  },
  loader: () => fetchAuthProviderAvailability(getSupabaseBrowserConfiguration()),
  head: () => ({
    meta: [
      { title: "Sign in — OCADE" },
      { name: "description", content: "Sign in to OCADE." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const availability: AuthProviderAvailability = Route.useLoaderData();
  const nextPath = safeNext(search.next) ?? "/";
  const configured = getSupabaseBrowserConfiguration().configured;

  const inbound = readOAuthErrorFromUrl(
    { error: search.error, error_description: search.error_description },
    typeof window !== "undefined" ? window.location.hash : "",
  );
  const inboundFriendly = inbound ? describeOAuthError("google", inbound.code, inbound.description) : null;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [usePassword, setUsePassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(inboundFriendly?.message ?? null);
  const [hint, setHint] = useState<string | null>(inboundFriendly?.hint ?? null);
  const [notice, setNotice] = useState<string | null>(search.message ?? null);

  useEffect(() => {
    if (!configured) return;
    let current = true;
    loadSupabaseClient()
      .then((supabase) => supabase.auth.getSession())
      .then(({ data }) => {
        if (current && data.session) navigate({ to: nextPath, replace: true });
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [configured, navigate, nextPath]);

  async function continueWithGoogle() {
    if (!availability.google) {
      setError("Google sign-in is not available yet.");
      setHint("Use a code sent to your email address instead.");
      return;
    }
    setBusy(true);
    setError(null);
    setHint(null);
    try {
      const supabase = await loadSupabaseClient();
      rememberNext(nextPath);
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (oauthError) {
        const friendly = describeOAuthError("google", oauthError.message);
        setError(friendly.message);
        setHint(friendly.hint ?? null);
        setBusy(false);
      }
    } catch (thrown) {
      const friendly = describeOAuthError("google", thrown);
      setError(friendly.message);
      setHint(friendly.hint ?? null);
      setBusy(false);
    }
  }

  async function sendEmailCode(event: FormEvent) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!address) {
      setError("Enter your email address.");
      return;
    }
    if (!availability.emailDelivery) {
      setError("Email codes are not available yet.");
      setHint("Continue with Google instead.");
      return;
    }
    const state = loadThrottle("otp_send", address);
    const wait = secondsUntilAllowed(state, Date.now());
    if (wait > 0) {
      setError(describeWait(wait));
      return;
    }
    setBusy(true);
    setError(null);
    setHint(null);
    try {
      const { error: sendError } = await (await loadSupabaseClient()).auth.signInWithOtp({ email: address });
      if (sendError) {
        saveThrottle("otp_send", address, recordFailure(state, Date.now()));
        setError(friendlyOtpError(sendError.message));
        setBusy(false);
        return;
      }
      saveThrottle("otp_send", address, recordSuccess());
      setNotice(OTP_SENT_NOTICE);
      navigate({ to: "/auth/verify", search: { identifier: address, next: nextPath } });
    } catch {
      setError("OCADE could not send a code just now. Try again in a moment.");
      setBusy(false);
    }
  }

  async function signInWithPassword(event: FormEvent) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!address || !password) {
      setError("Enter your email address and password.");
      return;
    }
    const state = loadThrottle("password_signin", address);
    const wait = secondsUntilAllowed(state, Date.now());
    if (wait > 0) {
      setError(describeWait(wait));
      return;
    }
    setBusy(true);
    setError(null);
    setHint(null);
    try {
      const { error: signInError } = await (await loadSupabaseClient()).auth.signInWithPassword({ email: address, password });
      if (signInError) {
        saveThrottle("password_signin", address, recordFailure(state, Date.now()));
        setError("That email and password did not match.");
        setHint("Forgot it? Choose “Use an email code instead” below, or reset your password.");
        setBusy(false);
        return;
      }
      saveThrottle("password_signin", address, recordSuccess());
      navigate({ to: nextPath });
    } catch {
      setError("OCADE could not sign you in just now. Try again in a moment.");
      setBusy(false);
    }
  }

  if (!configured) {
    return (
      <AuthShell title="Sign in" subtitle="This deployment has no account service configured yet, so signing in is not possible here.">
        <Link to="/" className="flex h-10 items-center justify-center rounded-md border border-border text-sm text-foreground transition-colors hover:bg-accent">
          Back to Chat
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Sign in to OCADE"
      subtitle="Continue with Google, or have a six-digit code sent to your email."
      footer={
        <>
          By continuing you accept the <Link to="/terms">Terms &amp; Conditions</Link> and the{" "}
          <Link to="/privacy">Privacy Policy</Link>.
        </>
      }
    >
      {availability.google ? (
        <>
          <button
            type="button"
            onClick={continueWithGoogle}
            disabled={busy}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : null}
            Continue with Google
          </button>
          <div className="my-5 flex items-center gap-3 text-[13px] text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            or
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      ) : null}

      {usePassword ? (
        <form onSubmit={signInWithPassword} className="space-y-3">
          <EmailField email={email} setEmail={setEmail} />
          <label className="block">
            <span className="sr-only">Password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Password"
              className="h-10 w-full rounded-md border border-border bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring"
            />
          </label>
          <SubmitButton busy={busy}>Sign in</SubmitButton>
        </form>
      ) : availability.emailDelivery ? (
        <form onSubmit={sendEmailCode} className="space-y-3">
          <EmailField email={email} setEmail={setEmail} />
          <SubmitButton busy={busy}>Send code</SubmitButton>
        </form>
      ) : (
        <p className="text-[13px] text-muted-foreground">Email codes are not available on this deployment yet.</p>
      )}

      <button
        type="button"
        onClick={() => {
          setUsePassword((current) => !current);
          setError(null);
          setHint(null);
        }}
        className="mt-3 w-full text-center text-[13px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
      >
        {usePassword ? "Use an email code instead" : "Use a password instead"}
      </button>

      {error ? (
        <p className="mt-4 text-[13px] text-foreground" role="alert">
          {error}
          {hint ? <span className="mt-1 block text-muted-foreground">{hint}</span> : null}
        </p>
      ) : notice ? (
        <p className="mt-4 text-[13px] text-muted-foreground" role="status">
          {notice}
        </p>
      ) : null}
    </AuthShell>
  );
}

function EmailField({ email, setEmail }: { email: string; setEmail: (value: string) => void }) {
  return (
    <label className="block">
      <span className="sr-only">Email address</span>
      <input
        type="email"
        autoComplete="email"
        inputMode="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="you@example.com"
        className="h-10 w-full rounded-md border border-border bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring"
      />
    </label>
  );
}

function SubmitButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="flex h-10 w-full items-center justify-center gap-2 rounded-md border border-border text-sm font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-60"
    >
      {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
}
