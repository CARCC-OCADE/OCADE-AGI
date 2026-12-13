/**
 * Six-digit email code entry (`/auth/verify`). Reconstructed from `src/routes/auth.verify.tsx`
 * (`_ssr/auth.verify-C0tZ4Tbd.mjs`). Client-only (`ssr: false`).
 */
import { useEffect, useState, type FormEvent } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { z } from "zod";
import { AuthShell } from "../components/AuthShell";
import { loadSupabaseClient } from "../integrations/supabase/client";
import { describeResend, friendlyOtpError, secondsUntilResend } from "../lib/auth/otp";
import { describeWait, loadThrottle, recordFailure, recordSuccess, saveThrottle, secondsUntilAllowed } from "../lib/auth/throttle";
import { safeNext } from "../lib/auth/safe-next";

const UNREACHABLE = "OCADE could not be reached just now. Check your connection and try again.";

export const Route = createFileRoute("/auth/verify")({
  ssr: false,
  validateSearch: z.object({
    identifier: z.string().email(),
    next: z.string().optional(),
  }),
  head: () => ({ meta: [{ title: "Enter your code — OCADE" }, { name: "robots", content: "noindex" }] }),
  component: VerifyPage,
});

function VerifyPage() {
  const { identifier, next } = Route.useSearch();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [resending, setResending] = useState(false);
  const [lastSentAt, setLastSentAt] = useState(() => Date.now());
  const [cooldown, setCooldown] = useState(60);
  const [throttle, setThrottle] = useState(() => loadThrottle("otp_verify", identifier));
  const [wait, setWait] = useState(0);

  useEffect(() => {
    const tick = () => setWait(secondsUntilAllowed(throttle, Date.now()));
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [throttle]);

  useEffect(() => {
    const tick = () => setCooldown(secondsUntilResend(lastSentAt, Date.now()));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [lastSentAt]);

  const target = safeNext(next) ?? "/";

  async function verify(e: FormEvent) {
    e.preventDefault();
    const supabase = await loadSupabaseClient().catch(() => null);
    if (!supabase) {
      setError(UNREACHABLE);
      return;
    }
    const remaining = secondsUntilAllowed(throttle, Date.now());
    if (remaining > 0) {
      setError(describeWait(remaining));
      return;
    }
    setBusy(true);
    setError(null);
    const parsed = z
      .string()
      .trim()
      .regex(/^\d{6}$/, "Enter the six-digit code we sent you.")
      .safeParse(code);
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      setBusy(false);
      return;
    }
    let checked;
    try {
      checked = await supabase.auth.verifyOtp({ email: identifier, token: parsed.data, type: "email" });
    } catch {
      setError(UNREACHABLE);
      setBusy(false);
      return;
    }
    const { error: err } = checked;
    if (err) {
      const next = recordFailure(throttle, Date.now());
      setThrottle(next);
      saveThrottle("otp_verify", identifier, next);
      const delay = secondsUntilAllowed(next, Date.now());
      setError([friendlyOtpError(err.message), describeWait(delay)].filter(Boolean).join(" "));
      setBusy(false);
      return;
    }
    const cleared = recordSuccess();
    setThrottle(cleared);
    saveThrottle("otp_verify", identifier, cleared);
    navigate({ to: target, replace: true });
  }

  async function sendAgain() {
    const supabase = await loadSupabaseClient();
    setError(null);
    setResent(false);
    setLastSentAt(Date.now());
    const { error: err } = await supabase.auth.signInWithOtp({ email: identifier });
    if (err) setError(friendlyOtpError(err.message));
    else setResent(true);
  }

  async function resend() {
    if (cooldown > 0 || resending) return;
    setResending(true);
    try {
      await sendAgain();
    } catch {
      setError(UNREACHABLE);
    } finally {
      setResending(false);
    }
  }

  return (
    <AuthShell
      title="Enter your code"
      subtitle={`We sent a one-time code to ${identifier}.`}
      footer={
        <>
          Wrong address?{" "}
          <Link to="/auth" className="text-foreground underline-offset-4 hover:underline">
            Go back
          </Link>
        </>
      }
    >
      <form onSubmit={verify} className="flex flex-col gap-4">
        <label htmlFor="code" className="sr-only">Six-digit code</label>
        <input
          id="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          className="h-12 rounded-md border border-border bg-transparent text-center font-mono text-xl tracking-[0.4em] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
          placeholder="000000"
        />
        <button
          type="submit"
          disabled={busy || wait > 0}
          className="flex h-10 items-center justify-center gap-2 rounded-md bg-primary text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {wait > 0 ? `Wait ${wait}s` : "Verify and continue"}
        </button>
        <button
          type="button"
          onClick={resend}
          disabled={cooldown > 0 || resending}
          className="flex min-h-6 items-center justify-center gap-2 text-[13px] text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-70"
        >
          {resending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
          {describeResend(cooldown)}
        </button>
        <p aria-live="polite" className="sr-only">{resent ? "A new code has been sent." : ""}</p>
        {resent ? (
          <p className="text-[13px] text-muted-foreground">A new code is on its way. The previous one no longer works.</p>
        ) : null}
        {error ? (
          <p role="alert" className="text-[13px] text-foreground">{error}</p>
        ) : null}
      </form>
    </AuthShell>
  );
}
