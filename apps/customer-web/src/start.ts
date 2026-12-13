/**
 * TanStack Start instance: request and function middleware. Reconstructed from
 * `_ssr/start-D8dLsMRB.mjs` (`src/start.ts`).
 *
 * - `attachSupabaseAuth` sends the signed-in user's access token with each server
 *   function call. It never sends a service-role key.
 * - `errorMiddleware` turns an unexpected server error into the generic error page.
 * - `csrfMiddleware` guards server functions against cross-site requests.
 */
import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { loadSupabaseClient } from "./integrations/supabase/client";
import { getSupabaseBrowserConfiguration } from "./integrations/supabase/configuration";
import { mayUseCachedSession } from "./lib/auth/session-failure";
import { renderErrorPage } from "./lib/security/error-page";

const attachSupabaseAuth = createMiddleware({ type: "function" }).client(async ({ next }) => {
  if (!getSupabaseBrowserConfiguration().configured) return next({ headers: {} });
  const supabase = await loadSupabaseClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  try {
    return await next({ headers: token ? { Authorization: `Bearer ${token}` } : {} });
  } catch (error) {
    // A server refusal of a session that the local cache still holds: sign out locally, but
    // only when the refusal is genuine and not a network failure.
    if (token && error instanceof Error && error.message.includes("Unauthorized:")) {
      supabase.auth.getUser().then(({ error: refused }) => {
        if (refused && !mayUseCachedSession(refused)) void supabase.auth.signOut({ scope: "local" });
      });
    }
    throw error;
  }
});

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    // Errors that already carry an HTTP status are answers, not failures: pass them through.
    if (error != null && typeof error === "object" && "statusCode" in error) throw error;
    console.error(error);
    return new Response(renderErrorPage(), { status: 500, headers: { "content-type": "text/html; charset=utf-8" } });
  }
});

const csrfMiddleware = createCsrfMiddleware({ filter: (context) => context.handlerType === "serverFn" });

export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth],
  requestMiddleware: [csrfMiddleware, errorMiddleware],
}));
