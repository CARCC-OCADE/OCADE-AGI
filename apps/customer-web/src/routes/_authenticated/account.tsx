/**
 * Account: who is signed in, sign out, and the account deletion request. Written for this app
 * (no bundle source). The deletion request calls `requestAccountDeletion`, which calls the
 * `ocade_request_account_deletion` RPC; a failure is shown as the server reports it.
 */
import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { AppShell } from "../../components/AppShell";
import { requestAccountDeletion } from "../../lib/account/account.functions";
import { useSession } from "../../lib/auth/session";
import { signOutHere } from "../../lib/auth/sign-out";

const CONFIRMATION = "DELETE";

export const Route = createFileRoute("/_authenticated/account")({
  head: () => ({ meta: [{ title: "Account — OCADE" }, { name: "robots", content: "noindex" }] }),
  component: AccountPage,
});

function AccountPage() {
  const { user } = useSession();
  const [typed, setTyped] = useState("");
  const deletion = useMutation({
    mutationFn: () => requestAccountDeletion(),
    onSuccess: () => void signOutHere(),
  });

  function submitDeletion(event: FormEvent) {
    event.preventDefault();
    if (typed !== CONFIRMATION || deletion.isPending) return;
    deletion.mutate();
  }

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-xl px-5 py-8">
        <h1 className="text-lg font-semibold tracking-tight text-foreground">Account</h1>

        <section className="mt-8 border-t border-border/60 pt-6">
          <h2 className="text-sm font-medium text-foreground">Signed in as</h2>
          <p className="mt-1 text-sm text-muted-foreground">{user?.email ?? "Your account"}</p>
          <button
            type="button"
            onClick={() => void signOutHere()}
            className="mt-4 h-9 rounded-md border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Sign out
          </button>
        </section>

        <section className="mt-10 border-t border-border/60 pt-6">
          <h2 className="text-sm font-medium text-foreground">Delete your account</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            This sends a request to delete your account and its content. To confirm, type {CONFIRMATION} below.
          </p>
          <form onSubmit={submitDeletion} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <label className="flex-1">
              <span className="sr-only">Type {CONFIRMATION} to confirm</span>
              <input
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                autoComplete="off"
                placeholder={CONFIRMATION}
                className="h-10 w-full rounded-md border border-border bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring"
              />
            </label>
            <button
              type="submit"
              disabled={typed !== CONFIRMATION || deletion.isPending}
              className="h-10 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {deletion.isPending ? "Sending…" : "Request account deletion"}
            </button>
          </form>
          {deletion.isError ? (
            <p className="mt-3 text-sm text-foreground" role="alert">
              {deletion.error instanceof Error ? deletion.error.message : "Your deletion request could not be sent."}
            </p>
          ) : null}
          {deletion.isSuccess ? (
            <p className="mt-3 text-sm text-muted-foreground" role="status">
              Your deletion request was sent. Signing you out on this device.
            </p>
          ) : null}
        </section>
      </div>
    </AppShell>
  );
}
