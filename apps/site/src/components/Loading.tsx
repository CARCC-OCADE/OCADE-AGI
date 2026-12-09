import { useEffect, useState } from "react";

/**
 * Loaders by duration. Nothing shows for the first 100ms, so fast answers do not flicker.
 * Up to a second a single line of text says what is happening. Past a second, skeleton
 * rows hold the place of the content, so the layout does not jump when it arrives.
 */

export type LoadingStage = "none" | "inline" | "skeleton";

export const INLINE_AFTER_MS = 100;
export const SKELETON_AFTER_MS = 1000;

export function loadingStageAt(elapsedMs: number): LoadingStage {
  if (elapsedMs < INLINE_AFTER_MS) return "none";
  if (elapsedMs < SKELETON_AFTER_MS) return "inline";
  return "skeleton";
}

/** The stage for a request that is `active` right now. Timers run only while it is active. */
export function useLoadingStage(active: boolean): LoadingStage {
  const [stage, setStage] = useState<LoadingStage>("none");

  useEffect(() => {
    if (!active) {
      setStage("none");
      return;
    }
    const inline = window.setTimeout(() => setStage("inline"), INLINE_AFTER_MS);
    const skeleton = window.setTimeout(() => setStage("skeleton"), SKELETON_AFTER_MS);
    return () => {
      window.clearTimeout(inline);
      window.clearTimeout(skeleton);
    };
  }, [active]);

  return active ? stage : "none";
}

export function LoadingState({ stage, label, rows = 2 }: { stage: LoadingStage; label: string; rows?: number }) {
  if (stage === "none") return null;
  if (stage === "inline") {
    return (
      <p role="status" className="loading-inline">
        {label}
      </p>
    );
  }
  return (
    <div className="skeleton-group">
      <div aria-hidden="true">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="skeleton skeleton-row" />
        ))}
      </div>
      <p role="status" className="hint">
        {label}
      </p>
    </div>
  );
}
