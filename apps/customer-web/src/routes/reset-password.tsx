/**
 * Choose a new password from an emailed link (`/reset-password`). Reconstructed from
 * `src/routes/reset-password.tsx` (`_ssr/reset-password-CIawZ2bt.mjs`). Client-only.
 *
 * An unparseable URL is treated as "no evidence". This gate fails closed: a wrong "yes"
 * would hand over somebody else's account.
 */
import { useEffect, useState, type FormEvent } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { AuthShell } from "../components/AuthShell";
import { loadSupabaseClient } from "../integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Choose a new password — OCADE" },
      { name: "description", content: "Set a new password for your OCADE account from your reset link." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});

type RecoveryEvidence =
  | { kind: "none" }
  | { kind: "error"; message: string }
  | { kind: "recovery_token" }
  | { kind: "recovery_code"; code: string };

function paramsOf(raw: string): URLSearchParams {
  return new URLSearchParams(raw.startsWith("#") || raw.startsWith("?") ? raw.slice(1) : raw);
}

/** What a navigation says about a password reset, and nothing else. */
export function readRecoveryEvidence(href: string): RecoveryEvidence {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return { kind: "none" };
  }
  const hash = paramsOf(url.hash);
  const query = url.searchParams;
  const described = hash.get("error_description") ?? query.get("error_description");
  if (described) return { kind: "error", message: described };
  const code = hash.get("error") ?? query.get("error");
  if (code) return { kind: "error", message: code };
  if (hash.get("type") === "recovery" && hash.get("access_token")) return { kind: "recovery_token" };
  const pkce = query.get("code");
  if (pkce) return { kind: "recovery_code", code: pkce };
  return { kind: "none" };
}

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [linkValid, setLinkValid] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  /** Visible password text, so a long passphrase typed on a phone can be checked. */
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    loadSupabaseClient().then((supabase) => {
      if (cancelled) return;
      const { data: sub } = supabase.auth.onAuthStateChange((event) => {
        if (event === "PASSWORD_RECOVERY" && !cancelled) {
          setLinkValid(true);
          setReady(true);
        }
      });
      unsubscribe = () => sub.subscription.unsubscribe();
    });

    async function checkTheLink() {
      const supabase = await loadSupabaseClient();
      const evidence = readRecoveryEvidence(window.location.href);
      if (evidence.kind === "error") {
        if (!cancelled) {
          setError(evidence.message);
          setReady(true);
        }
        return;
      }
      if (evidence.kind === "recovery_code") {
        const { error: exchangeError } = await supabase.auth
          .exchangeCodeForSession(evidence.code)
          .catch((e: unknown) => ({ error: e }));
        if (cancelled) return;
        setLinkValid(!exchangeError);
        setReady(true);
        return;
      }
      if (cancelled) return;
      if (evidence.kind === "recovery_token") {
        // The client raises PASSWORD_RECOVERY from the hash; if it never does, stop waiting.
        window.setTimeout(() => !cancelled && setReady(true), 8000);
        return;
      }
      setReady(true);
    }

    checkTheLink().catch((cause: unknown) => {
      if (cancelled) return;
      setError(cause instanceof Error ? cause.message : "That link could not be checked.");
      setReady(true);
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const supabase = await loadSupabaseClient().catch(() => null);
    if (!supabase) {
      setError("This page could not reach OCADE just now. Check your connection and try again.");
      return;
    }
    setError(null);
    if (password.length < 8) {
      setError("Your new password needs at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Both passwords must match.");
      return;
    }
    setBusy(true);
    const { error: err } = await supabase.auth
      .updateUser({ password })
      .catch((cause: unknown) => ({ error: cause instanceof Error ? cause : new Error(String(cause)) }));
    setBusy(false);
    if (err) {
      setError(
        /same.*password|should be different/i.test(err.message)
          ? "That is the password you already had. Choose a different one."
          : /expired|invalid|token/i.test(err.message)
            ? "This reset link has expired. Ask for a new one from the sign-in page."
            : "That password could not be saved. Try again in a moment.",
      );
      return;
    }
    setDone(true);
    setTimeout(() => navigate({ to: "/", replace: true }), 1200);
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle="Set a new password for your OCADE account."
      footer={
        <>
          Changed your mind?{" "}
          <Link to="/auth" className="underline underline-offset-2">
            Back to sign in
          </Link>
          .
        </>
      }
    >
      {!ready ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> Checking your reset link…
        </p>
      ) : done ? (
        <p role="status" className="text-sm text-foreground">Your password is updated. Taking you to Chat…</p>
      ) : !linkValid ? (
        <div className="space-y-3">
          <p role="alert" className="text-sm text-foreground">
            {error ?? "This reset link is no longer valid. Ask for a new one from the sign-in page."}
          </p>
          <Link to="/auth" className="flex h-10 items-center justify-center rounded-md border border-border text-sm text-foreground hover:bg-accent">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <label className="block">
            <span className="sr-only">New password</span>
            <input
              type={visible ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="New password (8 characters or more)"
              className="h-10 w-full rounded-md border border-border bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring"
            />
          </label>
          <label className="block">
            <span className="sr-only">Confirm new password</span>
            <input
              type={visible ? "text" : "password"}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Type it again"
              className="h-10 w-full rounded-md border border-border bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring"
            />
          </label>
          <button type="button" onClick={() => setVisible((v) => !v)} className="text-[13px] text-muted-foreground hover:text-foreground">
            {visible ? "Hide passwords" : "Show passwords"}
          </button>
          {error ? <p role="alert" className="text-[13px] text-foreground">{error}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : null}
            Save new password
          </button>
        </form>
      )}
    </AuthShell>
  );
}
