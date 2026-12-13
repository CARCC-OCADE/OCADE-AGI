/**
 * OAuth return page (`/auth/callback`). Reconstructed from `src/routes/auth.callback.tsx`
 * (`_ssr/auth.callback-C5U5Z0nQ.mjs`). Client-only (`ssr: false`).
 */
import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { AuthShell } from "../components/AuthShell";
import { loadSupabaseClient } from "../integrations/supabase/client";
import { describeOAuthError, readOAuthErrorFromUrl } from "../lib/auth/oauth-errors";
import { rememberedNext, safeNext } from "../lib/auth/safe-next";

export const Route = createFileRoute("/auth/callback")({
  ssr: false,
  validateSearch: z.object({
    next: z.string().optional(),
    code: z.string().optional(),
    state: z.string().optional(),
    error: z.string().optional(),
    error_description: z.string().optional(),
  }),
  head: () => ({ meta: [{ title: "Signing you in — OCADE" }, { name: "robots", content: "noindex" }] }),
  component: CallbackPage,
});

function CallbackPage() {
  const { next, code, error: providerError, error_description } = Route.useSearch();
  const navigate = useNavigate();
  const inbound = readOAuthErrorFromUrl(
    { error: providerError, error_description },
    typeof window !== "undefined" ? window.location.hash : "",
  );
  const inboundFriendly = inbound ? describeOAuthError("google", inbound.code, inbound.description) : null;
  const [error, setError] = useState<string | null>(inboundFriendly?.message ?? null);
  const [hint, setHint] = useState<string | null>(inboundFriendly?.hint ?? null);

  useEffect(() => {
    if (error) return;
    const target = safeNext(next ?? rememberedNext()) ?? "/";
    let cancelled = false;
    let done = false;

    const fail = (cause: unknown) => {
      if (cancelled || done) return;
      const friendly = describeOAuthError("google", cause);
      setError(friendly.message);
      setHint(friendly.hint ?? null);
    };

    const finish = async () => {
      const supabase = await loadSupabaseClient();
      if (cancelled || done) return;
      const { data, error: userError } = await supabase.auth.getUser();
      if (cancelled || done) return;
      if (userError || !data.user) return;
      done = true;
      navigate({ to: target, replace: true });
    };

    const restore = async () => {
      const supabase = await loadSupabaseClient();
      try {
        const { data } = await supabase.auth.getSession();
        if (cancelled) return;
        if (data.session) {
          await finish();
          return;
        }
        const authCode = code ?? new URLSearchParams(window.location.search).get("code");
        if (authCode) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(authCode);
          if (cancelled) return;
          // A replayed code is already exchanged; the session is what counts, so that is not a failure.
          if (exchangeError && !/code verifier|already/i.test(exchangeError.message)) {
            fail(exchangeError.message);
            return;
          }
          await finish();
        }
      } catch (e) {
        fail(e);
      }
    };
    void restore();

    let unsubscribe: (() => void) | undefined;
    loadSupabaseClient().then((supabase) => {
      if (cancelled || done) return;
      const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
        if (cancelled || done || !session) return;
        void finish();
      });
      unsubscribe = () => sub.subscription.unsubscribe();
    });

    // The session can land in storage without an event reaching this tab; poll for it.
    const poll = window.setInterval(() => {
      if (cancelled || done) return;
      loadSupabaseClient()
        .then((supabase) => supabase.auth.getSession())
        .then(({ data }) => {
          if (data.session) void finish();
        })
        .catch(() => undefined);
    }, 1200);

    const timeout = window.setTimeout(() => {
      if (!cancelled && !done) {
        setError("Sign-in is taking longer than expected.");
        setHint("Your connection may have dropped. Please return to sign-in and try again.");
      }
    }, 15_000);

    return () => {
      cancelled = true;
      unsubscribe?.();
      window.clearInterval(poll);
      window.clearTimeout(timeout);
    };
  }, [code, error, navigate, next]);

  return (
    <AuthShell title="Signing you in" subtitle="Completing your sign-in — this should only take a moment.">
      {error ? (
        <div className="flex flex-col gap-3">
          <div role="alert" aria-live="polite" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <p className="font-medium">{error}</p>
            {hint ? <p className="mt-1 text-destructive/85">{hint}</p> : null}
          </div>
          <button
            onClick={() => navigate({ to: "/auth" })}
            className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground"
          >
            Back to sign-in
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 py-6 text-sm text-muted-foreground">
          <LoaderCircle className="h-5 w-5 animate-spin text-primary" />
          Verifying your session…
        </div>
      )}
    </AuthShell>
  );
}
