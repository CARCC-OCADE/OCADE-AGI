import { Button } from "@nous-research/ui/ui/components/button";
import { AlertTriangle } from "lucide-react";
import { createPortal } from "react-dom";
import { useDialogBehavior } from "@/hooks/useDialogBehavior";
import {
  DIALOG_BACKDROP,
  DIALOG_FOOTER,
  DIALOG_PANEL,
  DIALOG_PANEL_DESTRUCTIVE,
} from "@/lib/dialog-chrome";
import { cn, themedBody } from "@/lib/utils";

interface ConfirmDialogProps {
  cancelLabel?: string;
  confirmLabel?: string;
  description?: string;
  destructive?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  open: boolean;
  title: string;
}

export function ConfirmDialog({
  cancelLabel = "Cancel",
  confirmLabel = "Confirm",
  description,
  destructive = false,
  loading = false,
  onCancel,
  onConfirm,
  open,
  title,
}: ConfirmDialogProps) {
  // Destructive confirms open on Cancel so a stray Enter cannot delete.
  const panelRef = useDialogBehavior({
    open,
    onClose: onCancel,
    initialFocus: destructive ? "[data-cancel]" : "[data-confirm]",
  });

  if (!open) return null;

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      className={DIALOG_BACKDROP}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby={description ? "confirm-dialog-desc" : undefined}
        className={cn(
          themedBody,
          DIALOG_PANEL,
          "max-w-md",
          destructive && DIALOG_PANEL_DESTRUCTIVE,
        )}
      >
        <div
          className={cn(
            "flex items-start gap-3 p-4 border-b border-border",
            destructive && "bg-destructive/5",
          )}
        >
          {destructive && (
            <div
              aria-hidden
              className="flex h-8 w-8 shrink-0 items-center justify-center border border-destructive/50 bg-destructive/10 text-destructive"
            >
              <AlertTriangle className="h-4 w-4" />
            </div>
          )}

          <div className="flex-1 min-w-0 flex flex-col gap-1">
            <h2
              id="confirm-dialog-title"
              className="font-mondwest text-display text-base tracking-wider"
            >
              {title}
            </h2>

            {description && (
              <p
                id="confirm-dialog-desc"
                className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line"
              >
                {description}
              </p>
            )}
          </div>
        </div>

        <div className={DIALOG_FOOTER}>
          <Button
            data-cancel
            type="button"
            outlined
            onClick={onCancel}
            disabled={loading}
          >
            {cancelLabel}
          </Button>
          <Button
            data-confirm
            type="button"
            destructive={destructive}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? "…" : confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
