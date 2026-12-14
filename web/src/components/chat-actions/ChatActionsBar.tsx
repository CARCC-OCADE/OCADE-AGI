import { Button } from "@nous-research/ui/ui/components/button";
import type { Terminal } from "@xterm/xterm";
import { useEffect, useRef, useState, type RefObject } from "react";

import { CHAT_ACTIONS } from "@/components/chat-actions/actions";
import { sendPtySlashCommand } from "@/components/chat-actions/pty-slash";
import { sendCopyLastCommand } from "@/lib/chat-copy-last";
import { CopyLastButton } from "@/lib/chat-copy-last-button";
import { cn } from "@/lib/utils";

const ACTION_BUTTON_CLASS = cn(
  "normal-case tracking-normal font-normal",
  "rounded border border-current/30",
  "bg-black/20",
  "opacity-70 hover:opacity-100 hover:border-current/60",
  "transition-opacity duration-150",
  "px-2 py-1 text-xs sm:px-2.5 sm:py-1.5",
);

/**
 * Chat-tab overlay: the copy-last button (bottom-right, unchanged) plus the
 * message-action buttons (top-left). Owns the copy feedback state so ChatPage
 * only passes the PTY refs.
 */
export function ChatActionsBar({
  wsRef,
  termRef,
  color,
}: {
  wsRef: RefObject<WebSocket | null>;
  termRef: RefObject<Terminal | null>;
  color: string;
}) {
  const [copyState, setCopyState] = useState<"idle" | "copied">("idle");
  const copyResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copyResetRef.current) clearTimeout(copyResetRef.current);
    },
    [],
  );

  return (
    <>
      <CopyLastButton
        onClick={() =>
          sendCopyLastCommand({
            wsRef,
            termRef,
            copyResetRef,
            onCopied: () => setCopyState("copied"),
            onCopyReset: () => setCopyState("idle"),
          })
        }
        copied={copyState === "copied"}
        color={color}
      />

      <div
        role="toolbar"
        aria-label="Message actions"
        className="absolute left-2 top-2 z-10 flex items-center gap-1 sm:left-3 sm:top-3 lg:left-4 lg:top-4"
        style={{ color }}
      >
        {CHAT_ACTIONS.map(({ command, label, title, icon: Icon, confirm }) => (
          <Button
            key={command}
            ghost
            title={title}
            aria-label={title}
            onClick={() => {
              if (confirm && !window.confirm(confirm)) return;
              sendPtySlashCommand({ wsRef, termRef, command });
            }}
            className={ACTION_BUTTON_CLASS}
          >
            <span className="inline-flex items-center gap-1.5">
              <Icon className="h-3 w-3 shrink-0" />
              <span className="hidden min-[400px]:inline tracking-wide">{label}</span>
            </span>
          </Button>
        ))}
      </div>
    </>
  );
}
