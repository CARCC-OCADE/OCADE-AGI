import { Link } from "react-router";
import type { StatusResponse } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useI18n } from "@/i18n";
import { en } from "@/i18n/en";

/** Gateway + session summary for the System sidebar block (no separate strip chrome). */
export function SidebarStatusStrip({ status }: SidebarStatusStripProps) {
  const { t } = useI18n();

  if (status === null) {
    return (
      <div className="px-4 py-1.5" aria-hidden>
        <div className="h-2 w-[80%] max-w-full animate-pulse rounded-sm bg-midground/10" />
      </div>
    );
  }

  const gw = gatewayLine(status, t);
  const { activeSessionsLabel, gatewayStatusLabel } = t.app;

  return (
    <Link
      to="/sessions"
      title={t.app.statusOverview}
      className={cn(
        "flex flex-col justify-center text-left",
        "px-4 py-1 pointer-coarse:min-h-[44px]",
        "text-text-secondary",
        "transition-colors hover:text-midground",
        "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-midground/40",
        "focus-visible:ring-inset",
      )}
    >
      {/* Label/value rows: the label recedes, the value carries the weight. */}
      <dl className="flex flex-col gap-0.5 font-sans text-xs leading-snug tracking-[0.08em]">
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-text-tertiary">{gatewayStatusLabel}</dt>
          <dd className={cn("m-0 truncate font-medium", gw.tone)}>{gw.label}</dd>
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-text-tertiary">{activeSessionsLabel}</dt>
          <dd className="m-0 tabular-nums text-text-secondary">
            {status.active_sessions}
          </dd>
        </div>
      </dl>
    </Link>
  );
}

export function gatewayLine(
  status: StatusResponse,
  t: ReturnType<typeof useI18n>["t"],
): { label: string; tone: string } {
  const g = t.app.gatewayStrip;
  const byState: Record<string, { label: string; tone: string }> = {
    running: { label: g.running, tone: "text-success" },
    starting: { label: g.starting, tone: "text-warning" },
    startup_failed: { label: g.failed, tone: "text-destructive" },
    // Live: some channels offline. Retained on a dead PID: a watchdog hard-exited a wedged
    // process (gateway_exit_reason names it) — same verdict `ocade gateway status` prints.
    degraded: {
      label: g.degraded ?? en.app.gatewayStrip.degraded!,
      tone: status.gateway_running ? "text-warning" : "text-destructive",
    },
    stopped: { label: g.stopped, tone: "text-muted-foreground" },
  };
  // Alive but housekeeping stopped stamping the heartbeat: 'Running' would be the lie the
  // reporter saw (loop/housekeeping wedged while gateway_state.json still said running).
  if (status.gateway_heartbeat_stale_s != null) {
    return { label: g.heartbeatStale ?? en.app.gatewayStrip.heartbeatStale!, tone: "text-destructive" };
  }
  if (status.gateway_state && byState[status.gateway_state]) {
    return byState[status.gateway_state];
  }
  return status.gateway_running
    ? { label: g.running, tone: "text-success" }
    : { label: g.off, tone: "text-muted-foreground" };
}

interface SidebarStatusStripProps {
  status: StatusResponse | null;
}
