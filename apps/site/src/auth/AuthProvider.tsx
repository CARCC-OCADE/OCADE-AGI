import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { findSecondFactor, type SecondFactorState } from "./second-factor";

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

export interface SecondFactorValue {
  state: SecondFactorState;
  /** Runs the factor check again. Used by the error state. */
  retry: () => void;
}

const NOT_CONFIGURED: AuthState = {
  ready: false,
  session: null,
  configured: false,
  endedDeliberately: false,
  endSession: async () => undefined,
};

const NO_SECOND_FACTOR: SecondFactorValue = { state: { status: "clear" }, retry: () => undefined };

/** Exported for tests, which provide a signed-in or signed-out state without a Supabase client. */
export const AuthContext = createContext<AuthState>(NOT_CONFIGURED);
export const SecondFactorContext = createContext<SecondFactorValue>(NO_SECOND_FACTOR);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sessionState, setSessionState] = useState<{
    ready: boolean;
    session: Session | null;
    configured: boolean;
    endedDeliberately: boolean;
  }>(() => ({ ready: supabase === null, session: null, configured: supabase !== null, endedDeliberately: false }));
  const [secondFactor, setSecondFactor] = useState<SecondFactorState>({ status: "clear" });
  // Bumped whenever a result is superseded (sign-out, verified code, a newer check), so a late answer is dropped.
  const generation = useRef(0);
  // supabase-js re-emits SIGNED_IN on tab focus and cross-tab sync, so the check runs once per user.
  const checkedUserId = useRef<string | null>(null);

  const runCheck = useCallback((client: SupabaseClient) => {
    const attempt = ++generation.current;
    setSecondFactor({ status: "checking" });
    const publish = (result: SecondFactorState) => {
      if (attempt === generation.current) setSecondFactor(result);
    };
    // Deferred: supabase-js holds its auth lock while it calls listeners, so the check starts after the callback returns.
    setTimeout(() => {
      findSecondFactor(client).then(publish, () => publish({ status: "error" }));
    }, 0);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    // supabase-js emits INITIAL_SESSION once it has restored or completed the session,
    // so route guards must wait for `ready` instead of redirecting on the first render.
    const { data } = client.auth.onAuthStateChange((event, session) => {
      setSessionState((previous) => ({
        ready: true,
        session,
        configured: true,
        // A new session clears the mark; a session that ends without the user asking does not set it.
        endedDeliberately: session ? false : previous.endedDeliberately,
      }));
      if (event === "MFA_CHALLENGE_VERIFIED") {
        generation.current += 1;
        setSecondFactor({ status: "clear" });
        return;
      }
      if (!session) {
        generation.current += 1;
        checkedUserId.current = null;
        setSecondFactor({ status: "clear" });
        return;
      }
      if (event !== "SIGNED_IN" && event !== "INITIAL_SESSION") return;
      if (session.user.id === checkedUserId.current) return;
      checkedUserId.current = session.user.id;
      runCheck(client);
    });
    return () => data.subscription.unsubscribe();
  }, [runCheck]);

  const endSession = useCallback(async () => {
    if (!supabase) return;
    setSessionState((previous) => ({ ...previous, endedDeliberately: true }));
    const { error } = await supabase.auth.signOut();
    if (error) await supabase.auth.signOut({ scope: "local" });
  }, []);

  const retry = useCallback(() => {
    if (supabase) runCheck(supabase);
  }, [runCheck]);

  const value = useMemo<AuthState>(() => ({ ...sessionState, endSession }), [sessionState, endSession]);
  const factorValue = useMemo<SecondFactorValue>(() => ({ state: secondFactor, retry }), [secondFactor, retry]);
  return (
    <AuthContext.Provider value={value}>
      <SecondFactorContext.Provider value={factorValue}>{children}</SecondFactorContext.Provider>
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}

export function useSecondFactor(): SecondFactorValue {
  return useContext(SecondFactorContext);
}
