// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext, type AuthState } from "../auth/AuthProvider";
import { ConnectComputer } from "./ConnectComputer";

vi.mock("../lib/origin", () => ({ SITE_ORIGIN: "https://ocade.in", isOnSiteOrigin: () => true }));

const rows = vi.hoisted(() => ({ data: [] as unknown[] }));
vi.mock("../lib/supabase", () => ({
  supabaseConfig: { url: "https://mock-project.supabase.test", publishableKey: "sb_publishable_test" },
  supabase: {
    from: () => ({
      select: () => ({
        order: () => Promise.resolve({ data: rows.data, error: null }),
      }),
    }),
  },
}));

const signedIn: AuthState = {
  ready: true,
  configured: true,
  endedDeliberately: false,
  endSession: async () => undefined,
  session: { access_token: "t", user: { id: "u", email: "m@example.test" } } as unknown as Session,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(new Date("2026-12-10T12:00:00.000Z"));
  rows.data = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      new Response(JSON.stringify({ code: "482915", expires_at: "2026-12-10T12:10:00.000Z" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("ConnectComputer paired state", () => {
  it("hides the used code and shows a paired state once a new computer appears", async () => {
    render(
      <AuthContext.Provider value={signedIn}>
        <ConnectComputer />
      </AuthContext.Provider>,
    );
    await tick(0);
    fireEvent.click(screen.getByRole("button", { name: "Get a pairing code" }));
    await tick(0);
    expect(screen.getByText("482 915")).toBeTruthy();

    rows.data = [{ id: "d1", name: "Work laptop", platform: "linux", last_seen_at: null }];
    await tick(3100);

    expect(screen.queryByText("482 915")).toBeNull();
    expect(screen.queryByRole("timer")).toBeNull();
    expect(screen.getByText(/Your computer is connected/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Get a pairing code" })).toBeTruthy();
  });
});
