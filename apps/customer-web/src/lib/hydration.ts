/**
 * Client-only route checks wait until the root has committed its first render.
 * Reconstructed from the hydration block in `_ssr/router-CbuqDVNT.mjs`: a `beforeLoad`
 * that redirects before React hydrates changes the tree React matches against the
 * server HTML (React error #418).
 */

let markDone: (() => void) | undefined;
const hydrated: Promise<void> =
  typeof window === "undefined"
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
        markDone = resolve;
      });

/** Called once by the root, after its first commit. */
export function markHydrated(): void {
  markDone?.();
}

export function whenHydrated(): Promise<void> {
  return hydrated;
}
