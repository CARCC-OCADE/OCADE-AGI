// @vitest-environment jsdom
import { type ReactElement } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthContext, type AuthState } from "../auth/AuthProvider";
import { Account } from "./Account";
import { ConnectComputer } from "./ConnectComputer";
import { SignIn } from "./SignIn";
import { ResetPasswordRequest, ResetPasswordUpdate } from "./ResetPassword";
import { Settings } from "./Settings";
import { VerifyCode } from "./VerifyCode";
import { TaskPage } from "./Task";

/**
 * Cross-page UX rules: every form control has a visible or programmatic label, and no
 * button uses a generic verb (OK, Submit, Proceed) that says nothing about the outcome.
 */

// A configured client whose requests never settle, so the pages render their loading and
// form states without any network call. Only the rendered controls are under test here.
vi.mock("../lib/supabase", () => {
  const pending = new Promise(() => undefined);
  const chain = (): unknown =>
    new Proxy(() => undefined, {
      get: (_target, prop) => (prop === "then" ? pending.then.bind(pending) : chain()),
      apply: () => chain(),
    });
  return {
    supabaseConfig: { url: "https://mock-project.supabase.test", publishableKey: "sb_publishable_test" },
    supabase: chain(),
  };
});

afterEach(cleanup);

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

const signedOut: AuthState = { ...signedIn, session: null };

function renderPage(ui: ReactElement, state: AuthState = signedIn, path = "/") {
  return render(
    <AuthContext.Provider value={state}>
      <MemoryRouter initialEntries={[path]}>
        {ui}
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

const PAGES: Array<{ name: string; ui: () => ReactElement; state?: AuthState; path?: string }> = [
  { name: "sign in", ui: () => <SignIn />, state: signedOut, path: "/auth" },
  { name: "verify code", ui: () => <VerifyCode />, state: signedOut, path: "/auth/verify" },
  { name: "reset request", ui: () => <ResetPasswordRequest />, state: signedOut, path: "/reset-password" },
  // A signed-in state is a recovery visit, so the set-password form is rendered.
  { name: "reset update", ui: () => <ResetPasswordUpdate />, path: "/reset-password/update" },
  { name: "account", ui: () => <Account />, path: "/account-settings" },
  { name: "connect computer", ui: () => <ConnectComputer />, path: "/connect" },
  { name: "settings", ui: () => <Settings />, path: "/settings" },
  { name: "task", ui: () => <TaskPage />, path: "/task" },
];

describe.each(PAGES)("$name page", ({ ui, state, path }) => {
  it("gives every input, textarea and select an accessible name", () => {
    const { container } = renderPage(ui(), state, path);
    const controls = Array.from(container.querySelectorAll<HTMLElement>("input, textarea, select")).filter(
      (el) => (el as HTMLInputElement).type !== "hidden",
    );
    const unnamed = controls.filter((el) => {
      const labelled = (el as HTMLInputElement).labels?.length || el.getAttribute("aria-label") || el.getAttribute("aria-labelledby");
      return !labelled;
    });
    expect(unnamed.map((el) => el.outerHTML)).toEqual([]);
  });

  it("uses no generic OK, Submit or Proceed button labels", () => {
    renderPage(ui(), state, path);
    const generic = screen
      .queryAllByRole("button")
      .filter((button) => /^(ok|submit|proceed)$/i.test((button.textContent ?? "").trim()));
    expect(generic).toEqual([]);
  });
});

describe("sign-in form labels", () => {
  it("labels the email field and names the action by what it does", () => {
    renderPage(<SignIn />, signedOut, "/auth");
    expect(screen.getByLabelText("Email address")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Email me a sign-in code" })).toBeTruthy();
  });
});
