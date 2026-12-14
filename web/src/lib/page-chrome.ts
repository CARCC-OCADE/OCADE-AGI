/**
 * Shared chrome for dashboard pages.
 *
 * One rhythm for every page: a single stacked column with a compact 16px gap
 * on phones and a roomier 24px gap on desktop (spacious without wasting
 * the viewport). Sections are glass panels on the page's blue gradient canvas
 * so related controls read as one region (Common Region, Proximity).
 */

/**
 * Page root: fills the outlet, stacks sections on the blue canvas. The app
 * shell already pads the outlet horizontally, so only the vertical rhythm is set
 * here.
 */
export const PAGE_ROOT =
  "page-canvas flex min-h-0 w-full min-w-0 flex-1 flex-col gap-4 rounded-[var(--radius-card)] p-3 md:gap-6 md:p-4";

/** A titled group of related controls. */
export const PAGE_SECTION = "glass-surface flex min-w-0 flex-col gap-3 p-4 md:p-5";

/** Section heading inside a glass panel. */
export const PAGE_SECTION_TITLE =
  "font-mondwest text-xs uppercase tracking-[0.14em] text-midground/80";

/** Empty / zero-data state: one clear message and one next step (Peak-End, Jakob). */
export const PAGE_EMPTY =
  "flex flex-col items-center justify-center gap-2 py-10 text-center text-sm text-muted-foreground";

/** Icon-only and inline actions grow to a 44px hit area on touch (Fitts). */
export const PAGE_TOUCH_TARGET = "pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]";

/** Primary action: the single most likely next step gets the strongest fill (Von Restorff). */
export const PAGE_PRIMARY_ACTION =
  "border border-blue-500/60 bg-blue-600 text-white hover:bg-blue-500 focus-visible:outline-blue-400";
