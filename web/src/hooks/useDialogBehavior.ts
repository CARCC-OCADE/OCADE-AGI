import { useEffect, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";

/**
 * Keyboard behaviour shared by the dashboard's dialogs and menus.
 *
 * - One modal stack: only the top-most open dialog handles Escape and Tab, so
 *   a nested confirm (inside the model picker) closes itself, not its parent.
 * - Focus moves into the dialog on open (unless something inside already has
 *   it, e.g. an `autoFocus` input) and returns to the opener on close.
 * - Tab / Shift+Tab wrap inside the dialog panel.
 * - Body scroll is locked while any dialog is open.
 */

const dialogStack: symbol[] = [];

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
}

function trapTab(e: KeyboardEvent, root: HTMLElement) {
  const focusable = getFocusable(root);
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (!first || !last) {
    e.preventDefault();
    return;
  }
  const outside = !root.contains(active);
  if (e.shiftKey && (active === first || outside)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (active === last || outside)) {
    e.preventDefault();
    first.focus();
  }
}

interface DialogBehaviorOptions {
  open: boolean;
  onClose: () => void;
  /** Selector (inside the panel) to focus on open; default: first focusable. */
  initialFocus?: string;
}

/**
 * Attach to the dialog panel: `const panelRef = useDialogBehavior({...})`.
 * `onClose` is read through a ref, so inline callbacks never re-run the
 * open effect (which would steal focus back on every parent render).
 */
export function useDialogBehavior({
  open,
  onClose,
  initialFocus,
}: DialogBehaviorOptions): RefObject<HTMLDivElement | null> {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const token = Symbol("dialog");
    dialogStack.push(token);

    const prevActive = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) {
      const target =
        (initialFocus && panel.querySelector<HTMLElement>(initialFocus)) ||
        getFocusable(panel)[0];
      target?.focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== token) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
      } else if (e.key === "Tab" && panelRef.current) {
        trapTab(e, panelRef.current);
      }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      dialogStack.splice(dialogStack.indexOf(token), 1);
      prevActive?.focus?.();
    };
  }, [open, initialFocus]);

  return panelRef;
}

/**
 * Arrow / Home / End movement between the option buttons of a list or menu.
 * Returns true when it handled the key (caller should not run other logic).
 */
export function moveListFocus(
  e: ReactKeyboardEvent | KeyboardEvent,
  container: HTMLElement | null,
  selector = "[role='option'], button",
): boolean {
  if (!container) return false;
  const items = Array.from(container.querySelectorAll<HTMLElement>(selector));
  if (items.length === 0) return false;
  const idx = items.indexOf(document.activeElement as HTMLElement);
  const last = items.length - 1;
  let next: number;
  switch (e.key) {
    case "ArrowDown":
      next = idx < 0 || idx >= last ? 0 : idx + 1;
      break;
    case "ArrowUp":
      next = idx <= 0 ? last : idx - 1;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = last;
      break;
    default:
      return false;
  }
  e.preventDefault();
  items[next]?.focus();
  return true;
}

/**
 * Keyboard support for a popup menu (theme / language pickers): focuses the
 * selected option on open, arrows move between options, Escape closes and
 * returns focus to the opener, Tab closes and lets focus continue naturally.
 */
export function useMenuKeyboard({
  open,
  menuRef,
  onClose,
}: {
  open: boolean;
  menuRef: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const prevActive = document.activeElement as HTMLElement | null;
    const menu = menuRef.current;
    if (menu) {
      const options = Array.from(
        menu.querySelectorAll<HTMLElement>("[role='option']"),
      );
      const selected =
        options.find((o) => o.getAttribute("aria-selected") === "true") ??
        options[0];
      selected?.focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        prevActive?.focus?.();
        return;
      }
      if (e.key === "Tab") {
        // Refocus the opener first so the browser's default Tab continues
        // from there, not from an option that is about to unmount.
        prevActive?.focus?.();
        onCloseRef.current();
        return;
      }
      if (menuRef.current) moveListFocus(e, menuRef.current, "[role='option']");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, menuRef]);
}
