// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext, type AuthState } from "../auth/AuthProvider";
import { EdgeError } from "../lib/edge";
import { peekDeletionNotice } from "../lib/deletion-notice";
import { listAccountSessions } from "../lib/account-sessions";
import { Account } from "./Account";

// Every network-facing module is replaced. The delete call is the only one these tests drive.
const mocks = vi.hoisted(() => ({
  deleteAccount: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("../lib/edge-api", () => ({ deleteAccount: mocks.deleteAccount }));

vi.mock("../lib/account-sessions", () => ({
  listAccountSessions: vi.fn(async () => []),
  revokeAccountSession: vi.fn(),
  sessionIdFromAccessToken: () => null,
}));

// The page runs on the site origin only; jsdom's origin is localhost, so the check is pinned open here.
vi.mock("../lib/origin", () => ({
  SITE_ORIGIN: "https://ocade.in",
  isOnSiteOrigin: () => true,
}));

vi.mock("../lib/supabase", () => ({
  supabaseConfig: { url: "https://mock-project.supabase.test", publishableKey: "sb_publishable_test" },
  supabase: { auth: { signOut: mocks.signOut } },
}));

const ACCESS_TOKEN = "test-access-token";

function signedIn(endSession: AuthState["endSession"]): AuthState {
  return {
    ready: true,
    configured: true,
    endedDeliberately: false,
    endSession,
    session: {
      access_token: ACCESS_TOKEN,
      user: { id: "11111111-1111-4111-8111-111111111111", email: "member@example.test" },
    } as unknown as Session,
  };
}

function renderAccount(endSession = vi.fn(async () => undefined)) {
  const state = signedIn(endSession);
  render(
    <AuthContext.Provider value={state}>
      <MemoryRouter initialEntries={["/account-settings"]}>
        <Routes>
          <Route path="/account-settings" element={<Account />} />
          <Route path="/auth" element={<p>Sign-in page</p>} />
          <Route path="/" element={<p>Home page</p>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return { endSession };
}

/** Opens the dialog and types the confirmation word, leaving the form ready to submit. */
function openAndConfirm(word = "DELETE") {
  fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
  fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: word } });
}

function submitDeletion() {
  fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
}

beforeEach(() => {
  sessionStorage.clear();
  mocks.deleteAccount.mockReset();
  mocks.signOut.mockReset();
  mocks.signOut.mockResolvedValue({ error: null });
});

afterEach(cleanup);

describe("delete confirmation", () => {
  it("keeps the delete button disabled until DELETE is typed exactly", () => {
    renderAccount();
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    const submit = screen.getByRole("button", { name: "Delete my account" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: "delete" } });
    fireEvent.blur(screen.getByLabelText("Type DELETE to confirm"));
    expect(screen.getByText("Type DELETE in capitals to continue.")).toBeTruthy();
    expect(submit.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: "DELETE" } });
    expect(screen.queryByText("Type DELETE in capitals to continue.")).toBeNull();
    expect(submit.disabled).toBe(false);
    expect(mocks.deleteAccount).not.toHaveBeenCalled();
  });

  it("closes without a request and clears the typed word", () => {
    renderAccount();
    openAndConfirm("DEL");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    expect((screen.getByLabelText("Type DELETE to confirm") as HTMLInputElement).value).toBe("");
    expect(mocks.deleteAccount).not.toHaveBeenCalled();
  });
});

describe("delete success", () => {
  it("sends the JWT and the exact confirmation, then signs out and leaves the scheduled-deletion notice", async () => {
    mocks.deleteAccount.mockResolvedValue({ purgeAfter: new Date("2026-12-11T10:00:00.000Z") });
    const { endSession } = renderAccount();
    openAndConfirm();
    submitDeletion();

    await waitFor(() => expect(endSession).toHaveBeenCalledTimes(1));
    expect(mocks.deleteAccount).toHaveBeenCalledTimes(1);
    expect(mocks.deleteAccount).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: "https://mock-project.supabase.test" }),
      ACCESS_TOKEN,
    );
    expect(peekDeletionNotice()).toContain("Your account deletion is scheduled.");
  });
});

describe("delete refused for recent authentication", () => {
  it.each(["reauthentication_required", "second_factor_required"])(
    "asks the user to sign in again for %s, without signing out",
    async (code) => {
      mocks.deleteAccount.mockRejectedValue(new EdgeError(403, code));
      const { endSession } = renderAccount();
      openAndConfirm();
      submitDeletion();

      expect(await screen.findByRole("alert")).toHaveProperty(
        "textContent",
        expect.stringContaining("Confirm it is you before deleting. Sign in again, then retry."),
      );
      expect(endSession).not.toHaveBeenCalled();
      expect(peekDeletionNotice()).toBeNull();
      expect(screen.getByRole("button", { name: "Sign in again" })).toBeTruthy();
    },
  );

  it("signs out and opens sign-in with a way back to the account, when the user asks", async () => {
    mocks.deleteAccount.mockRejectedValue(new EdgeError(403, "reauthentication_required"));
    renderAccount();
    openAndConfirm();
    submitDeletion();
    fireEvent.click(await screen.findByRole("button", { name: "Sign in again" }));

    expect(await screen.findByText("Sign-in page")).toBeTruthy();
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });
});

describe("delete refused for an ended session", () => {
  it("says the session ended and offers sign-in again", async () => {
    mocks.deleteAccount.mockRejectedValue(new EdgeError(401, "unauthenticated"));
    const { endSession } = renderAccount();
    openAndConfirm();
    submitDeletion();

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Your session has ended. Sign in again, then retry."),
    );
    expect(screen.getByRole("button", { name: "Sign in again" })).toBeTruthy();
    expect(endSession).not.toHaveBeenCalled();
  });
});

describe("delete errors that a retry can fix", () => {
  it.each([
    ["a server failure", new EdgeError(500, "delete_failed")],
    ["a missing profile", new EdgeError(409, "profile_missing")],
    ["a dropped connection", new TypeError("Failed to fetch")],
  ])("shows the unchanged-account message for %s and lets the user retry", async (_label, failure) => {
    mocks.deleteAccount.mockRejectedValueOnce(failure).mockResolvedValueOnce({
      purgeAfter: new Date("2026-12-11T10:00:00.000Z"),
    });
    const { endSession } = renderAccount();
    openAndConfirm();
    submitDeletion();

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("We could not schedule the deletion. Your account is unchanged."),
    );
    expect(screen.queryByRole("button", { name: "Sign in again" })).toBeNull();
    expect(endSession).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Delete my account" }) as HTMLButtonElement).disabled).toBe(false);

    submitDeletion();
    await waitFor(() => expect(endSession).toHaveBeenCalledTimes(1));
    expect(mocks.deleteAccount).toHaveBeenCalledTimes(2);
  });

  it("points a request from another origin back to ocade.in", async () => {
    mocks.deleteAccount.mockRejectedValue(new EdgeError(403, "origin_not_allowed"));
    const { endSession } = renderAccount();
    openAndConfirm();
    submitDeletion();

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Account deletion works only from ocade.in."),
    );
    expect(endSession).not.toHaveBeenCalled();
  });
});

describe("sessions panel when the list call fails", () => {
  it("shows a calm status note with a retry, not an alert", async () => {
    vi.mocked(listAccountSessions).mockRejectedValueOnce(new Error("permission denied for function"));
    renderAccount();
    const note = await screen.findByRole("status");
    expect(note.textContent).toContain("Other signed-in sessions are not shown right now.");
    expect(note.textContent).toContain("You are still signed in on this device.");
    expect(note.textContent).not.toMatch(/could not|error|failed/i);
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
