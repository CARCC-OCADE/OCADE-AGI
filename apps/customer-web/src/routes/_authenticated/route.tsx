/**
 * The gate every signed-in destination inherits. Reconstructed from
 * `src/routes/_authenticated/route.tsx` (`_ssr/route-PHzfkCRA.mjs` layout,
 * `_ssr/route-v5jeT9uq.mjs` error component, route options in `router-CbuqDVNT.mjs`).
 *
 * Chat (`/`) is deliberately NOT under it: `/` renders for a signed-out visitor and
 * asks for an account at the moment they press Send.
 */
import { Link, Outlet, createFileRoute, isRedirect, redirect, useRouter } from "@tanstack/react-router";
import { loadSupabaseClient } from "../../integrations/supabase/client";
import { cachedSessionIsCurrent, mayUseCachedSession } from "../../lib/auth/session-failure";
import { whenHydrated } from "../../lib/hydration";
import { currentAssurance } from "../../lib/auth/assurance";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  head: () => ({ meta: [{ name: "robots", content: "noindex" }] }),
  beforeLoad: async ({ location }) => {
    if (typeof window === "undefined") return { user: null };
    await whenHydrated();
    const supabase = await loadSupabaseClient();
    const { data, error } = await supabase.auth.getUser();
    let user = error ? null : data.user;
    // A network failure may stand in the cached session, but a server refusal never may.
    if (error && !user && mayUseCachedSession(error)) {
      const { data: cached } = await supabase.auth.getSession();
      const session = cached.session;
      const expiresAt = session?.expires_at ? session.expires_at * 1000 : 0;
      if (session?.user && cachedSessionIsCurrent(session) && expiresAt > Date.now()) user = session.user;
    }
    if (!user) {
      throw redirect({
        to: "/auth",
        reloadDocument: true,
        search: { next: location.pathname + location.searchStr },
      });
    }
    try {
      const level = await currentAssurance();
      if (level.next === "aal2" && level.current !== "aal2") {
        throw redirect({ to: "/auth/challenge", search: { next: location.pathname + location.searchStr } });
      }
    } catch (cause) {
      if (isRedirect(cause)) throw cause;
    }
    return { user };
  },
  component: AuthedLayout,
  errorComponent: AuthedError,
});

function AuthedLayout() {
  return <Outlet />;
}

function AuthedError({ error, reset }: { error: unknown; reset: () => void }) {
  const router = useRouter();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center" role="alert">
        <h1 className="text-lg font-semibold text-foreground">This page didn't load</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {(error instanceof Error && error.message) || "Something went wrong loading this part of your workspace."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            Try again
          </button>
          <Link
            to="/"
            className="inline-flex h-9 items-center rounded-md border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Open Chat
          </Link>
        </div>
      </div>
    </div>
  );
}
