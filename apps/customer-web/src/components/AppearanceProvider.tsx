/**
 * The one authority for how OCADE looks: theme, reduced motion, high contrast.
 * Reconstructed from `AppearanceProvider` / `useAppearance` in `_ssr/router-CbuqDVNT.mjs`.
 *
 * localStorage answers the first paint (the boot script in `__root.tsx` reads the same key).
 * The `user_settings` row answers every other device. The browser value wins until the
 * account row has been read, and a late cloud read never overwrites a change the person just made.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getSupabaseBrowserConfiguration, } from "../integrations/supabase/configuration";
import { supabase } from "../integrations/supabase/client";

export type Theme = "dark" | "light";

export interface AppearancePrefs {
  theme: Theme;
  reducedMotion: boolean;
  highContrast: boolean;
}

export interface AppearanceValue extends AppearancePrefs {
  motionReduced: boolean;
  setAppearance: (patch: Partial<AppearancePrefs>) => void;
  saveError: string | null;
}

/** The key the boot script in `__root.tsx` reads. Changing one changes both. */
export const APPEARANCE_STORAGE_KEY = "ocade:appearance:v1";

const DEFAULTS: AppearancePrefs = { theme: "dark", reducedMotion: false, highContrast: false };

const AppearanceContext = createContext<AppearanceValue | null>(null);

export function useAppearance(): AppearanceValue {
  const value = useContext(AppearanceContext);
  if (!value) throw new Error("useAppearance must be used inside <AppearanceProvider>");
  return value;
}

function readLocal(): AppearancePrefs {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<AppearancePrefs>;
    return {
      theme: parsed.theme === "light" ? "light" : "dark",
      reducedMotion: parsed.reducedMotion === true,
      highContrast: parsed.highContrast === true,
    };
  } catch {
    return DEFAULTS;
  }
}

function writeLocal(prefs: AppearancePrefs): void {
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* storage is unavailable: the preference still applies for this page view */
  }
}

/** Applies the preferences to <html>, which is what the stylesheet reads. */
function applyToDocument(prefs: AppearancePrefs, osReducedMotion: boolean): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("light", prefs.theme === "light");
  root.classList.toggle("high-contrast", prefs.highContrast);
  root.classList.toggle("reduce-motion", prefs.reducedMotion || osReducedMotion);
  root.style.colorScheme = prefs.theme === "light" ? "light" : "dark";
}

const SAVE_FAILED = "Appearance is saved on this device only. Try again later.";

/** Writes the preferences to the account. Signed out is not a failure: the browser copy is the whole story. */
async function persist(prefs: AppearancePrefs): Promise<string | null> {
  try {
    if (!getSupabaseBrowserConfiguration().configured) return null;
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) return null;
    const { error } = await supabase
      .from("user_settings")
      .upsert(
        {
          user_id: userId,
          theme: prefs.theme,
          reduced_motion: prefs.reducedMotion,
          high_contrast: prefs.highContrast,
        },
        { onConflict: "user_id" },
      );
    return error ? SAVE_FAILED : null;
  } catch {
    return SAVE_FAILED;
  }
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<AppearancePrefs>(readLocal);
  const [osReducedMotion, setOsReducedMotion] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** Set by the first local change, so a late cloud read cannot undo it. */
  const touchedRef = useRef(false);

  useEffect(() => {
    applyToDocument(prefs, osReducedMotion);
  }, [prefs, osReducedMotion]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setOsReducedMotion(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (!getSupabaseBrowserConfiguration().configured) return;
    let cancelled = false;
    let loadedFor: string | null = null;

    async function load(userId: string) {
      if (loadedFor === userId) return;
      loadedFor = userId;
      const { data, error } = await supabase
        .from("user_settings")
        .select("theme, reduced_motion, high_contrast")
        .eq("user_id", userId)
        .maybeSingle();
      if (cancelled || error || !data || touchedRef.current) return;
      setPrefs((current) => {
        const next: AppearancePrefs = {
          theme: data.theme === "light" || data.theme === "dark" ? data.theme : current.theme,
          reducedMotion: typeof data.reduced_motion === "boolean" ? data.reduced_motion : current.reducedMotion,
          highContrast: typeof data.high_contrast === "boolean" ? data.high_contrast : current.highContrast,
        };
        writeLocal(next);
        return next;
      });
    }

    supabase.auth.getSession().then(({ data }) => {
      if (!cancelled && data.session) void load(data.session.user.id);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled) return;
      if (session) void load(session.user.id);
      else {
        loadedFor = null;
        touchedRef.current = false;
      }
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  const setAppearance = useCallback((patch: Partial<AppearancePrefs>) => {
    touchedRef.current = true;
    setPrefs((current) => {
      const next = { ...current, ...patch };
      writeLocal(next);
      void persist(next).then(setSaveError);
      return next;
    });
  }, []);

  const value = useMemo<AppearanceValue>(
    () => ({ ...prefs, motionReduced: prefs.reducedMotion || osReducedMotion, setAppearance, saveError }),
    [prefs, osReducedMotion, setAppearance, saveError],
  );

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}
