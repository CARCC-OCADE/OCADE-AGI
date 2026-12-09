import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

export interface AuthState {
  /** False until the first auth event (INITIAL_SESSION) has been delivered. */
  ready: boolean;
  session: Session | null;
  configured: boolean;
  /** True after the user ended the session on purpose, so the guard sends them home, not to sign-in. */
  endedDeliberately: boolean;
  /** Ends this device's session. Global scope first; this device only when the network refuses. */
  endSession: () => Promise<void>;
}

const NOT_CONFIGURED: AuthState = {
  ready: false,
  session: null,
  configured: false,
  endedDeliberately: false,
  endSession: async () => undefined,
};

/** Exported for tests, which provide a signed-in or signed-out state without a Supabase client. */
export const AuthContext = createContext<AuthState>(NOT_CONFIGURED);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sessionState, setSessionState] = useState<{
    ready: boolean;
    session: Session | null;
    configured: boolean;
    endedDeliberately: boolean;
  }>(() => ({ ready: supabase === null, session: null, configured: supabase !== null, endedDeliberately: false }));

  useEffect(() => {
    if (!supabase) return;
    // supabase-js emits INITIAL_SESSION once it has restored or completed the session,
    // so route guards must wait for `ready` instead of redirecting on the first render.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setSessionState((previous) => ({
        ready: true,
        session,
        configured: true,
        // A new session clears the mark; a session that ends without the user asking does not set it.
        endedDeliberately: session ? false : previous.endedDeliberately,
      }));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const endSession = useCallback(async () => {
    if (!supabase) return;
    setSessionState((previous) => ({ ...previous, endedDeliberately: true }));
    const { error } = await supabase.auth.signOut();
    if (error) await supabase.auth.signOut({ scope: "local" });
  }, []);

  const value = useMemo<AuthState>(() => ({ ...sessionState, endSession }), [sessionState, endSession]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
