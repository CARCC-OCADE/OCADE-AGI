import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useAuth } from "./AuthProvider";
import { SecondFactorGate } from "./SecondFactorGate";

/**
 * Protected-route guard. Waits for the initial session, then sends signed-out users to
 * sign-in. A user who ended the session on purpose goes to the home page instead. A signed-in
 * user whose session still owes a TOTP code sees the challenge before the children render.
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
    return <Navigate to="/auth" replace state={{ from: location.pathname }} />;
  }
  return <SecondFactorGate>{children}</SecondFactorGate>;
}
