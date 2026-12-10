// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext, type AuthState } from "../auth/AuthProvider";
import { ResetPasswordRequest, ResetPasswordUpdate } from "./ResetPassword";

// The Auth API is mocked; no request leaves the test. The page only calls these two methods.
const auth = vi.hoisted(() => ({
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({
  supabaseConfig: { url: "https://mock-project.supabase.test", publishableKey: "sb_publishable_test" },
  supabase: { auth },
}));

afterEach(cleanup);

beforeEach(() => {
  auth.resetPasswordForEmail.mockReset();
  auth.updateUser.mockReset();
});

const EMAIL = "member@example.test";
const UPDATE_URL = `${window.location.origin}/reset-password/update`;

const signedOut: AuthState = {
  ready: true,
  configured: true,
  endedDeliberately: false,
  endSession: async () => undefined,
  session: null,
};

/** A recovery visit: the link has produced a session, so the set-password form is shown. */
const recovering: AuthState = {
  ...signedOut,
  session: { access_token: "recovery-token", user: { id: "u1", email: EMAIL } } as unknown as Session,
};

const checking: AuthState = { ...signedOut, ready: false };

function renderAt(path: string, state: AuthState) {
  return render(
    <AuthContext.Provider value={state}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/reset-password" element={<ResetPasswordRequest />} />
          <Route path="/reset-password/update" element={<ResetPasswordUpdate />} />
          <Route path="/auth" element={<p>Sign-in page</p>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

function fillField(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe("request a reset link", () => {
  it("rejects a malformed address on blur and sends nothing", () => {
    renderAt("/reset-password", signedOut);
    fillField("Email address", "not-an-email");
    fireEvent.blur(screen.getByLabelText("Email address"));

    expect(screen.getByText("Enter an email address like name@example.com.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("asks Supabase for a link that returns to the update page, then says the same thing for any address", async () => {
    auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    renderAt("/reset-password", signedOut);
    fillField("Email address", `  ${EMAIL}  `);
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(await screen.findByRole("status")).toHaveProperty(
      "textContent",
      expect.stringContaining(`If an account exists for ${EMAIL}, we sent a link`),
    );
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith(EMAIL, { redirectTo: UPDATE_URL });
  });

  it("explains a rate limit and keeps the typed address", async () => {
    auth.resetPasswordForEmail.mockResolvedValue({
      data: null,
      error: { name: "AuthApiError", status: 429, code: "over_request_rate_limit", message: "slow down" },
    });
    renderAt("/reset-password", signedOut);
    fillField("Email address", EMAIL);
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Too many reset requests"),
    );
    expect((screen.getByLabelText("Email address") as HTMLInputElement).value).toBe(EMAIL);
  });

  it("tells the user to check the connection when the request never reaches the server", async () => {
    auth.resetPasswordForEmail.mockRejectedValue(new TypeError("Failed to fetch"));
    renderAt("/reset-password", signedOut);
    fillField("Email address", EMAIL);
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Check your connection and try again."),
    );
  });
});

describe("choose a new password", () => {
  it("waits for the link check before it shows the form", () => {
    renderAt("/reset-password/update", checking);
    expect(screen.getByRole("status").textContent).toBe("Checking your link...");
    expect(screen.queryByLabelText("New password")).toBeNull();
  });

  it("says the link is no longer valid when Supabase reported an error in the URL", () => {
    renderAt("/reset-password/update#error=access_denied&error_code=otp_expired", recovering);
    expect(screen.getByRole("heading", { name: "This reset link is no longer valid" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Request a new link" }).getAttribute("href")).toBe("/reset-password");
  });

  it("says the link is no longer valid when the check finds no session, such as a used link", () => {
    renderAt("/reset-password/update", signedOut);
    expect(screen.getByRole("heading", { name: "This reset link is no longer valid" })).toBeTruthy();
    expect(screen.queryByLabelText("New password")).toBeNull();
  });

  it("refuses a password under the minimum length before calling the Auth API", () => {
    renderAt("/reset-password/update", recovering);
    fillField("New password", "1234567");
    fireEvent.blur(screen.getByLabelText("New password"));

    expect(screen.getByText("Use at least 8 characters.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("accepts a password of exactly the minimum length", async () => {
    auth.updateUser.mockResolvedValue({ data: {}, error: null });
    renderAt("/reset-password/update", recovering);
    fillField("New password", "12345678");
    fillField("Confirm new password", "12345678");
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));

    await waitFor(() => expect(auth.updateUser).toHaveBeenCalledWith({ password: "12345678" }));
  });

  it("refuses a confirmation that does not match", () => {
    renderAt("/reset-password/update", recovering);
    fillField("New password", "correct horse");
    fillField("Confirm new password", "correct horsf");
    fireEvent.blur(screen.getByLabelText("Confirm new password"));

    expect(screen.getByText("The two passwords do not match.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("saves a valid password once and confirms", async () => {
    auth.updateUser.mockResolvedValue({ data: {}, error: null });
    renderAt("/reset-password/update", recovering);
    fillField("New password", "correct horse battery");
    fillField("Confirm new password", "correct horse battery");
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));

    expect(await screen.findByRole("heading", { name: "Password updated" })).toBeTruthy();
    expect(auth.updateUser).toHaveBeenCalledTimes(1);
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "correct horse battery" });
  });

  it("moves to the expired state when the session ends during the save", async () => {
    auth.updateUser.mockResolvedValue({
      data: { user: null },
      error: { name: "AuthSessionMissingError", message: "Auth session missing!" },
    });
    renderAt("/reset-password/update", recovering);
    fillField("New password", "correct horse battery");
    fillField("Confirm new password", "correct horse battery");
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));

    expect(await screen.findByRole("heading", { name: "This reset link is no longer valid" })).toBeTruthy();
  });

  it("explains a weak password and keeps the form", async () => {
    auth.updateUser.mockResolvedValue({
      data: null,
      error: { name: "AuthWeakPasswordError", code: "weak_password", status: 422, message: "weak" },
    });
    renderAt("/reset-password/update", recovering);
    fillField("New password", "password1234");
    fillField("Confirm new password", "password1234");
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("too weak"));
    expect(screen.getByRole("heading", { name: "Choose a new password" })).toBeTruthy();
  });

  it("asks for a different password when the server refuses the old one", async () => {
    auth.updateUser.mockResolvedValue({
      data: null,
      error: { name: "AuthApiError", code: "same_password", status: 422, message: "same" },
    });
    renderAt("/reset-password/update", recovering);
    fillField("New password", "correct horse battery");
    fillField("Confirm new password", "correct horse battery");
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("different from your current one"),
    );
  });

  it("says the password is unchanged after an unexpected failure", async () => {
    auth.updateUser.mockResolvedValue({
      data: null,
      error: { name: "AuthUnknownError", status: 500, message: "boom" },
    });
    renderAt("/reset-password/update", recovering);
    fillField("New password", "correct horse battery");
    fillField("Confirm new password", "correct horse battery");
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("It is unchanged"));
  });
});
