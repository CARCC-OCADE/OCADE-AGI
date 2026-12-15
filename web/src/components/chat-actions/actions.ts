import { GitBranch, Pencil, RotateCcw, Undo2, type LucideIcon } from "lucide-react";

/**
 * Message actions for the embedded TUI. Each one is a TUI slash command typed
 * over the PTY, because the transcript is rendered by the TUI and not by React.
 * Per-message buttons are not possible here, so these act on the conversation's
 * latest turn or the session. `/rewind` opens the TUI's own picker, and `/undo`
 * is the TUI's own undo.
 */
export const CHAT_ACTIONS: readonly {
  command: string;
  label: string;
  title: string;
  icon: LucideIcon;
  /** Browser confirm before sending; for actions that discard conversation state. */
  confirm?: string;
}[] = [
  {
    command: "/retry",
    label: "regenerate",
    title: "Regenerate the last response (resend the last prompt)",
    icon: RotateCcw,
  },
  {
    command: "/rewind",
    label: "edit",
    title: "Edit and resend an earlier prompt",
    icon: Pencil,
  },
  {
    command: "/undo",
    label: "undo",
    title: "Undo the last turn and re-prompt",
    icon: Undo2,
    confirm: "Undo the last turn?",
  },
  {
    command: "/branch",
    label: "branch",
    title: "Branch this conversation into a new session",
    icon: GitBranch,
  },
];
