// @vitest-environment jsdom
// Dialog keyboard contract: a nested dialog owns Escape and Tab while it is
// open, closing it hands them back to the parent, and focus returns to the
// opener when a dialog closes.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useDialogBehavior } from "./useDialogBehavior";

function Dialog({
  label,
  open,
  onClose,
}: {
  label: string;
  open: boolean;
  onClose: () => void;
}) {
  const panelRef = useDialogBehavior({ open, onClose });
  if (!open) return null;
  return (
    <div ref={panelRef} role="dialog" aria-label={label}>
      <button type="button" data-testid={`${label}-first`}>
        first
      </button>
      <button type="button" data-testid={`${label}-last`}>
        last
      </button>
    </div>
  );
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

function press(key: string, init: KeyboardEventInit = {}) {
  document.dispatchEvent(new KeyboardEvent("keydown", { key, ...init }));
}

describe("useDialogBehavior", () => {
  it("Escape closes only the top-most dialog", async () => {
    const outerClose = vi.fn();
    const innerClose = vi.fn();
    await act(async () =>
      root.render(
        <>
          <Dialog label="outer" open onClose={outerClose} />
          <Dialog label="inner" open onClose={innerClose} />
        </>,
      ),
    );

    press("Escape");
    expect(innerClose).toHaveBeenCalledTimes(1);
    expect(outerClose).not.toHaveBeenCalled();

    // Inner closes; the outer dialog is top again and takes the next Escape.
    await act(async () =>
      root.render(
        <>
          <Dialog label="outer" open onClose={outerClose} />
          <Dialog label="inner" open={false} onClose={innerClose} />
        </>,
      ),
    );
    press("Escape");
    expect(outerClose).toHaveBeenCalledTimes(1);
    expect(innerClose).toHaveBeenCalledTimes(1);
  });

  it("Tab wraps from the last control to the first inside the panel", async () => {
    await act(async () =>
      root.render(<Dialog label="solo" open onClose={() => {}} />),
    );
    const first = document.querySelector<HTMLElement>(
      '[data-testid="solo-first"]',
    )!;
    const last = document.querySelector<HTMLElement>(
      '[data-testid="solo-last"]',
    )!;

    last.focus();
    press("Tab");
    expect(document.activeElement).toBe(first);

    first.focus();
    press("Tab", { shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("returns focus to the opener when the dialog closes", async () => {
    const opener = document.createElement("button");
    opener.textContent = "open";
    document.body.append(opener);
    opener.focus();

    await act(async () =>
      root.render(<Dialog label="solo" open onClose={() => {}} />),
    );
    expect(document.activeElement).toBe(
      document.querySelector('[data-testid="solo-first"]'),
    );

    await act(async () =>
      root.render(<Dialog label="solo" open={false} onClose={() => {}} />),
    );
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
