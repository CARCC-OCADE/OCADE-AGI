// @vitest-environment jsdom
import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INLINE_AFTER_MS, LoadingState, SKELETON_AFTER_MS, loadingStageAt, useLoadingStage } from "./Loading";

afterEach(cleanup);

describe("loadingStageAt", () => {
  it("shows nothing under 100ms, a line of text to 1s, and skeleton rows after", () => {
    expect(loadingStageAt(0)).toBe("none");
    expect(loadingStageAt(INLINE_AFTER_MS - 1)).toBe("none");
    expect(loadingStageAt(INLINE_AFTER_MS)).toBe("inline");
    expect(loadingStageAt(SKELETON_AFTER_MS - 1)).toBe("inline");
    expect(loadingStageAt(SKELETON_AFTER_MS)).toBe("skeleton");
  });
});

describe("useLoadingStage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("escalates while a request is active and resets when it finishes", () => {
    const { result, rerender } = renderHook(({ active }) => useLoadingStage(active), {
      initialProps: { active: true },
    });
    expect(result.current).toBe("none");

    act(() => vi.advanceTimersByTime(INLINE_AFTER_MS));
    expect(result.current).toBe("inline");

    act(() => vi.advanceTimersByTime(SKELETON_AFTER_MS - INLINE_AFTER_MS));
    expect(result.current).toBe("skeleton");

    rerender({ active: false });
    expect(result.current).toBe("none");
  });

  it("a fast request never leaves the none stage", () => {
    const { result, rerender } = renderHook(({ active }) => useLoadingStage(active), {
      initialProps: { active: true },
    });
    act(() => vi.advanceTimersByTime(40));
    rerender({ active: false });
    act(() => vi.advanceTimersByTime(2000));
    expect(result.current).toBe("none");
  });
});

describe("LoadingState", () => {
  it("renders nothing in the none stage", () => {
    const { container } = render(<LoadingState stage="none" label="Loading computers..." />);
    expect(container.textContent).toBe("");
  });

  it("announces the inline stage as a status message", () => {
    render(<LoadingState stage="inline" label="Loading computers..." />);
    expect(screen.getByRole("status").textContent).toBe("Loading computers...");
  });

  it("keeps the skeleton rows out of the accessibility tree and announces the label", () => {
    const { container } = render(<LoadingState stage="skeleton" label="Loading computers..." rows={3} />);
    expect(container.querySelectorAll(".skeleton-row")).toHaveLength(3);
    expect(container.querySelector("[aria-hidden='true']")).not.toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Loading computers...");
  });
});
