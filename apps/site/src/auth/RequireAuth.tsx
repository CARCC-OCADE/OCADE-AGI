import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useAuth } from "./AuthProvider";

/**
 * Protected-route guard. Waits for the initial session, then sends signed-out users to
 * sign-in. A user who ended the session on purpose goes to the home page instead.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { ready, session, configured, endedDeliberately } = useAuth();
  const location = useLocation();

  if (!configured) {
    return (
      <p role="alert" className="notice">
        This site is not configured for sign-in. The build is missing its public Supabase settings.
      </p>
    );
  }
  if (!ready) {
    return <p role="status">Checking your session...</p>;
  }
  if (!session) {
    if (endedDeliberately) return <Navigate to="/" replace />;
    return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}
