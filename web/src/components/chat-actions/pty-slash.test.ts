import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PTY_SUBMIT_DELAY_MS, sendPtySlashCommand } from "./pty-slash";

const OPEN = 1;

describe("sendPtySlashCommand", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", { OPEN, CONNECTING: 0, CLOSED: 3 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("types the command and submits it with a separate Return", () => {
    const send = vi.fn();
    const focus = vi.fn();
    const wsRef = { current: { readyState: OPEN, send } as unknown as WebSocket };
    const termRef = { current: { focus } as never };

    expect(sendPtySlashCommand({ wsRef, termRef, command: "/branch" })).toBe(true);

    expect(send).toHaveBeenLastCalledWith("/branch");
    expect(focus).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(PTY_SUBMIT_DELAY_MS);
    expect(send.mock.calls).toEqual([["/branch"], ["\r"]]);
  });

  it("returns false and sends nothing while the socket is closed", () => {
    const send = vi.fn();
    const wsRef = { current: { readyState: 3, send } as unknown as WebSocket };

    expect(sendPtySlashCommand({ wsRef, termRef: { current: null }, command: "/retry" })).toBe(false);
    vi.advanceTimersByTime(PTY_SUBMIT_DELAY_MS);
    expect(send).not.toHaveBeenCalled();
  });

  it("skips the Return when the socket closes during the submit delay", () => {
    const send = vi.fn();
    const ws = { readyState: OPEN, send } as unknown as WebSocket;
    const wsRef = { current: ws };

    sendPtySlashCommand({ wsRef, termRef: { current: null }, command: "/undo" });
    (ws as { readyState: number }).readyState = 3;
    vi.advanceTimersByTime(PTY_SUBMIT_DELAY_MS);

    expect(send.mock.calls).toEqual([["/undo"]]);
  });
});
