/**
 * Second-factor challenge at sign-in (`/auth/challenge`). Reconstructed from
 * `src/routes/auth.challenge.tsx` (`_ssr/auth.challenge-D8BOrqUu.mjs`). Client-only.
 *
 * An enrolled account whose session is `aal1` has proved one factor, not the other.
 *
 * NOT RECONSTRUCTED: the recovery-code path (`redeemRecoveryCode`). It calls the
 * recovery server function, which relies on the service-role client, so it is out of
 * scope here. See RECONSTRUCTION.md.
 */
import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { z } from "zod";
import { AuthShell } from "../components/AuthShell";
import { answerChallenge, listVerifiedFactors } from "../lib/auth/assurance";
import { safeNext } from "../lib/auth/safe-next";
import { loadSupabaseClient } from "../integrations/supabase/client";

export const Route = createFileRoute("/auth/challenge")({
  ssr: false,
  validateSearch: z.object({ next: z.string().optional() }),
  head: () => ({ meta: [{ title: "Confirm it is you — OCADE" }, { name: "robots", content: "noindex" }] }),
  component: ChallengePage,
});

function ChallengePage() {
  const { next } = Route.useSearch();
  const [factors, setFactors] = useState<{ id: string; name: string }[] | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const verified = await listVerifiedFactors();
      setFactors(verified);
      setFactorId(verified[0]?.id ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read this account.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const destination = safeNext(next ?? null) ?? "/";

  const confirm = useCallback(async () => {
    if (!factorId) return;
    setBusy(true);
    setError(null);
    try {
      await answerChallenge(factorId, code);
      window.location.assign(destination);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  }, [factorId, code, destination]);

  return (
    <AuthShell title="Confirm it is you" subtitle="Enter the six-digit code from your authenticator app.">
      {factors === null && error ? (
        <div role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => void load()}>Retry</button>
        </div>
      ) : factors === null ? (
        <p role="status">
          <LoaderCircle aria-hidden /> Reading this account…
        </p>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void confirm();
          }}
        >
          {factors.length > 1 ? (
            <label>
              <span>Which authenticator app</span>
              <select value={factorId ?? ""} onChange={(event) => setFactorId(event.target.value)}>
                {factors.map((factor) => (
                  <option key={factor.id} value={factor.id}>
                    {factor.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label>
            <span>Six-digit code from your authenticator app</span>
            <input
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              placeholder="000000"
            />
          </label>
          {error ? <p role="alert">{error}</p> : null}
          <button type="submit" disabled={busy || code.length !== 6 || !factorId}>
            {busy ? <LoaderCircle aria-hidden /> : null} Confirm
          </button>
        </form>
      )}
      <button
        type="button"
        onClick={() => void loadSupabaseClient().then((supabase) => supabase.auth.signOut({ scope: "local" })).then(() => window.location.assign("/auth"))}
      >
        Use a different account
      </button>
    </AuthShell>
  );
}
