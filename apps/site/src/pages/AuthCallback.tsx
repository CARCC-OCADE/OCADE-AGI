import { Link, Navigate, useSearchParams } from "react-router";
import { useAuth } from "../auth/AuthProvider";
import { readReturnPath } from "../lib/return-path";
import { supabase } from "../lib/supabase";

/**
 * Lands the Google redirect. supabase-js exchanges the PKCE code on load and publishes the
 * session; this page waits for that, then sends the user to where they were going.
 */
export function AuthCallback() {
  const { ready, session, configured } = useAuth();
  const [params] = useSearchParams();
  const providerError = params.get("error_description") ?? params.get("error");

  if (!configured || !supabase) {
    return (
      <p role="alert" className="notice">
        Sign-in is unavailable because the site is missing its public Supabase settings.
      </p>
    );
  }
  if (session) return <Navigate to={readReturnPath()} replace />;
  if (providerError) {
    return (
      <section className="narrow">
        <h1>Sign-in did not finish</h1>
        <p>Google did not complete sign-in. Nothing was changed on your account.</p>
        <Link className="button primary" to="/auth">
          Try again
        </Link>
      </section>
    );
  }
  if (!ready) return <p role="status">Finishing sign-in...</p>;
  return (
    <section className="narrow">
      <h1>Sign-in did not finish</h1>
      <p>The sign-in link may have expired. Start again to get a new one.</p>
      <Link className="button primary" to="/auth">
        Start again
      </Link>
    </section>
  );
}
