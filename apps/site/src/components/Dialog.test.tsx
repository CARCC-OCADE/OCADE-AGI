// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "./Dialog";

afterEach(cleanup);

function Harness({ onClose = () => undefined }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Delete account
      </button>
      <Dialog
        open={open}
        title="Delete your account?"
        onClose={() => {
          onClose();
          setOpen(false);
        }}
      >
        <input aria-label="Type DELETE to confirm" />
        <button type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </Dialog>
    </>
  );
}

describe("Dialog focus management", () => {
  it("moves focus into the dialog when it opens", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Type DELETE to confirm"));
  });

  it("restores focus to the opener when Escape closes it", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const opener = screen.getByRole("button", { name: "Delete account" });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("restores focus to the opener when the Cancel button closes it", () => {
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Delete account" });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(opener);
  });

  it("wraps Tab from the last control back to the first, and Shift+Tab the other way", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    const input = screen.getByLabelText("Type DELETE to confirm");
    const cancel = screen.getByRole("button", { name: "Cancel" });

    cancel.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(cancel);
  });

  it("is labelled by its title and marked modal", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    const dialog = screen.getByRole("dialog", { name: "Delete your account?" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
  });

  it("renders nothing while closed", () => {
    render(<Dialog open={false} title="Hidden" onClose={() => undefined}>x</Dialog>);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
