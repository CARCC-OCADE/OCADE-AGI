/**
 * Client-only session hook. Reads the Supabase session and follows its changes.
 * Reconstructed from `useSession` in `_ssr/router-CbuqDVNT.mjs`.
 * Not for use inside a route `beforeLoad`: the `_authenticated` gate owns SSR-safe access.
 */
import { useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { loadSupabaseClient } from "../../integrations/supabase/client";

export interface SessionState {
  user: User | null;
  session: Session | null;
  loading: boolean;
}

export function useSession(): SessionState {
  const [state, setState] = useState<SessionState>({ user: null, session: null, loading: true });

  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | undefined;

    const settle = (session: Session | null) => {
      if (!mounted) return;
      setState({ user: session?.user ?? null, session, loading: false });
    };

    loadSupabaseClient()
      .then((supabase) => {
        if (!mounted) return;
        supabase.auth.getSession().then(({ data }) => settle(data.session)).catch(() => settle(null));
        const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
          if (!mounted) return;
          setState({ user: session?.user ?? null, session, loading: false });
        });
        unsubscribe = () => sub.subscription.unsubscribe();
      })
      .catch(() => settle(null));

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, []);

  return state;
}
