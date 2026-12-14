/**
 * Shared chrome for the dashboard's modal dialogs.
 *
 * The "glass" lives on the backdrop (blur + translucent scrim) so the page
 * reads as depth behind the dialog. The panel itself stays opaque `bg-card`,
 * per `dashboard-modal-shell.ts`: a translucent panel lets the page bleed
 * through and hurts readability. Structure comes from borders and dividers
 * (common region) rather than extra colour.
 */
export const DIALOG_BACKDROP =
  "fixed inset-0 z-[100] flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm";

export const DIALOG_PANEL =
  "relative flex w-full flex-col border border-border bg-card shadow-2xl ring-1 ring-foreground/5";

/** Destructive dialogs get a red frame so the risk reads before the copy does. */
export const DIALOG_PANEL_DESTRUCTIVE = "border-destructive/60 ring-destructive/20";

export const DIALOG_HEADER = "border-b border-border p-5 pb-3";

export const DIALOG_FOOTER =
  "flex items-center justify-end gap-2 border-t border-border p-3";
