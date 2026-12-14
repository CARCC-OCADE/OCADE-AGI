// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CHAT_ACTIONS } from "./actions";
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

  it.each(CHAT_ACTIONS.map((a) => [a.command, a.title] as const))(
    "%s sends its slash command, then Return after the submit delay",
    (command, title) => {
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

  it("sends nothing when the chat socket is not open", () => {
    const ws = fakeSocket(0);
    render(ws);

    act(() => button(CHAT_ACTIONS[0].title).click());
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
