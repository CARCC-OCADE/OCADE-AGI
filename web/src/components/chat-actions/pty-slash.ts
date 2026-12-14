import type { RefObject } from "react";
import type { Terminal } from "@xterm/xterm";

/**
 * Gap between the slash text and Return. Ink's tokenizer coalesces a burst
 * into a paste unless Return arrives as its own event; 100ms is the value
 * `/copy` (chat-copy-last.ts) has been verified with.
 */
export const PTY_SUBMIT_DELAY_MS = 100;

/**
 * Types a TUI slash command into the chat PTY and submits it. The embedded
 * TUI owns the transcript, so message actions are commands, not React state.
 * Returns false and sends nothing when the socket is not open.
 */
export function sendPtySlashCommand(opts: {
  wsRef: RefObject<WebSocket | null>;
  termRef: RefObject<Terminal | null>;
  command: string;
}): boolean {
  const ws = opts.wsRef.current;
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  ws.send(opts.command);
  setTimeout(() => {
    const s = opts.wsRef.current;
    if (s && s.readyState === WebSocket.OPEN) s.send("\r");
  }, PTY_SUBMIT_DELAY_MS);
  opts.termRef.current?.focus();
  return true;
}
