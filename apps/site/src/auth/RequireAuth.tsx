import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useAuth } from "./AuthProvider";

/** Protected-route guard. Waits for the initial session, then sends signed-out users to sign-in. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { ready, session, configured } = useAuth();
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
    return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}
