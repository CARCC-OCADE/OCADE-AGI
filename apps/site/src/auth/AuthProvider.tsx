import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

export interface AuthState {
  /** False until the first auth event (INITIAL_SESSION) has been delivered. */
  ready: boolean;
  session: Session | null;
  configured: boolean;
}

const AuthContext = createContext<AuthState>({ ready: false, session: null, configured: false });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() => ({
    ready: supabase === null,
    session: null,
    configured: supabase !== null,
  }));

  useEffect(() => {
    if (!supabase) return;
    // supabase-js emits INITIAL_SESSION once it has restored or completed the session,
    // so route guards must wait for `ready` instead of redirecting on the first render.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setState({ ready: true, session, configured: true });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
