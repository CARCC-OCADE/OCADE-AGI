import { loadSupabaseClient } from "../../integrations/supabase/client";

/**
 * Clears this browser's session and goes to the sign-in page. The redirect happens even when
 * the sign-out call fails, so the person is never left on a screen they meant to leave.
 */
export async function signOutHere(): Promise<void> {
  try {
    await (await loadSupabaseClient()).auth.signOut({ scope: "local" });
  } catch {
    // Fall through to the redirect: the local session is still dropped on the next load.
  }
  window.location.assign("/auth");
}
