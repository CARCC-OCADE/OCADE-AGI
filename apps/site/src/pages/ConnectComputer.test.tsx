// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext, type AuthState } from "../auth/AuthProvider";
import { ConnectComputer } from "./ConnectComputer";

// The page creates codes on the site origin only; jsdom's origin is localhost, so the check is pinned open here.
vi.mock("../lib/origin", () => ({
  SITE_ORIGIN: "https://ocade.in",
  isOnSiteOrigin: () => true,
}));

// supabase: null skips the device list query, so fetch sees only the pairing calls.
vi.mock("../lib/supabase", () => ({
  supabaseConfig: { url: "https://mock-project.supabase.test", publishableKey: "sb_publishable_test" },
  supabase: null,
}));

const START_URL = "https://mock-project.supabase.test/functions/v1/ocade-device-pair/start";
const T0 = new Date("2026-12-10T12:00:00.000Z").getTime();
const TEN_MINUTES = 10 * 60 * 1000;
const DEVICE_TOKEN = "device-token-must-never-render-0123456789";

const signedIn: AuthState = {
  ready: true,
  configured: true,
  endedDeliberately: false,
  endSession: async () => undefined,
  session: {
    access_token: "test-access-token",
    user: { id: "11111111-1111-4111-8111-111111111111", email: "member@example.test" },
  } as unknown as Session,
};

interface Reply {
  status: number;
  body: unknown;
}

function installFetch(replies: Reply[]) {
  const queue = [...replies];
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
    const reply = queue.shift();
    if (!reply) throw new Error("Unexpected request");
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function codeReply(code: string, issuedAt: number, extra: Record<string, unknown> = {}): Reply {
  return { status: 200, body: { code, expires_at: new Date(issuedAt + TEN_MINUTES).toISOString(), ...extra } };
}

function renderPage() {
  return render(
    <AuthContext.Provider value={signedIn}>
      <ConnectComputer />
    </AuthContext.Provider>,
  );
}

/** Clicks the code button and lets the fetch promise chain settle under fake timers. */
async function clickButton(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ConnectComputer pairing code", () => {
  it("asks the start endpoint with the user's session and submits no code itself", async () => {
    const fetchMock = installFetch([codeReply("482915", T0)]);
    renderPage();

    await clickButton("Get a pairing code");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(START_URL);
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer test-access-token");
    expect(init?.body ?? null).toBeNull();
  });

  it("shows the one-time code and a countdown that ticks down", async () => {
    installFetch([codeReply("482915", T0)]);
    renderPage();

    await clickButton("Get a pairing code");

    expect(screen.getByText("482 915")).toBeTruthy();
    expect(screen.getByRole("timer").textContent).toBe("10:00");
    await advance(61_000);
    expect(screen.getByRole("timer").textContent).toBe("8:59");
  });

  it("hides the code at expiry and gets a new one from the new-code button", async () => {
    const fetchMock = installFetch([codeReply("482915", T0), codeReply("731064", T0 + TEN_MINUTES)]);
    renderPage();
    await clickButton("Get a pairing code");

    await advance(TEN_MINUTES);

    expect(screen.queryByText("482 915")).toBeNull();
    expect(screen.queryByRole("timer")).toBeNull();
    expect(screen.getByText(/This code has expired/)).toBeTruthy();

    await clickButton("Get a new code");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText("731 064")).toBeTruthy();
    expect(screen.getByRole("timer").textContent).toBe("10:00");
    expect(screen.queryByText(/This code has expired/)).toBeNull();
  });

  it("never shows a device token, even if the answer carries one", async () => {
    installFetch([codeReply("482915", T0, { token: DEVICE_TOKEN, device_id: "dev-1" })]);
    renderPage();

    await clickButton("Get a pairing code");

    expect(screen.getByText("482 915")).toBeTruthy();
    expect(document.body.innerHTML).not.toContain(DEVICE_TOKEN);
    expect(document.body.innerHTML).not.toContain("test-access-token");
  });

  it("asks the user to sign in again when the session has ended", async () => {
    installFetch([{ status: 401, body: { error: "authentication_required" } }]);
    renderPage();

    await clickButton("Get a pairing code");

    expect(screen.getByRole("alert").textContent).toMatch(/Sign in again/);
    expect(screen.queryByRole("timer")).toBeNull();
  });

  it("offers a retry when the service fails", async () => {
    installFetch([{ status: 503, body: { error: "service_unavailable" } }]);
    renderPage();

    await clickButton("Get a pairing code");

    expect(screen.getByRole("alert").textContent).toMatch(/try again/);
    expect(screen.getByRole("button", { name: "Get a pairing code" })).toBeTruthy();
  });
});
