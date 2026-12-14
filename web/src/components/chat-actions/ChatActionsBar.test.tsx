// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChatActionsBar } from "./ChatActionsBar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@nous-research/ui/ui/components/button", () => ({
  Button: ({
    children,
    ghost,
    onClick,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { ghost?: boolean }) => {
    void ghost;
    return (
      <button type="button" onClick={onClick} {...props}>
        {children}
      </button>
    );
  },
}));

const OPEN = 1;

function fakeSocket(readyState = OPEN) {
  return { readyState, send: vi.fn() } as unknown as WebSocket & { send: ReturnType<typeof vi.fn> };
}

describe("ChatActionsBar", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", { OPEN, CONNECTING: 0, CLOSED: 3 });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function render(ws: WebSocket | null) {
    const wsRef = { current: ws };
    const termRef = { current: null };
    act(() => {
      root.render(<ChatActionsBar wsRef={wsRef} termRef={termRef} color="#fff" />);
    });
    return wsRef;
  }

  function button(title: string): HTMLButtonElement {
    const found = container.querySelector<HTMLButtonElement>(`button[title="${title}"]`);
    if (!found) throw new Error(`no button titled ${title}`);
    return found;
  }

  // Literal pairs, not derived from the render table, so a mis-wired button fails here.
  const EXPECTED: Array<[title: string, command: string]> = [
    ["Regenerate the last response (resend the last prompt)", "/retry"],
    ["Edit and resend an earlier prompt", "/rewind"],
    ["Undo the last turn and re-prompt", "/undo"],
    ["Branch this conversation into a new session", "/branch"],
  ];

  it.each(EXPECTED)(
    "%s sends %s, then Return after the submit delay",
    (title, command) => {
      vi.spyOn(window, "confirm").mockReturnValue(true);
      const ws = fakeSocket();
      render(ws);

      act(() => button(title).click());
      expect(ws.send).toHaveBeenCalledTimes(1);
      expect(ws.send).toHaveBeenLastCalledWith(command);

      act(() => vi.advanceTimersByTime(99));
      expect(ws.send).toHaveBeenCalledTimes(1);

      act(() => vi.advanceTimersByTime(1));
      expect(ws.send).toHaveBeenCalledTimes(2);
      expect(ws.send).toHaveBeenLastCalledWith("\r");
    },
  );

  it("asks before undo and sends nothing when the user declines", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const ws = fakeSocket();
    render(ws);

    act(() => button("Undo the last turn and re-prompt").click());
    act(() => vi.advanceTimersByTime(200));

    expect(confirm).toHaveBeenCalledWith("Undo the last turn?");
    expect(ws.send).not.toHaveBeenCalled();
  });

  it("sends nothing when the chat socket is not open", () => {
    const ws = fakeSocket(0);
    render(ws);

    act(() => button("Regenerate the last response (resend the last prompt)").click());
    act(() => vi.advanceTimersByTime(200));

    expect(ws.send).not.toHaveBeenCalled();
  });

  it("keeps copy-last wired: sends /copy and shows copied feedback", () => {
    const ws = fakeSocket();
    render(ws);

    const copy = container.querySelector<HTMLButtonElement>('button[title^="Copy last"]')!;
    act(() => copy.click());

    expect(ws.send).toHaveBeenCalledWith("/copy");
    expect(copy.textContent).toContain("copied");

    act(() => vi.advanceTimersByTime(1500));
    expect(copy.textContent).toContain("copy last response");
  });
});
