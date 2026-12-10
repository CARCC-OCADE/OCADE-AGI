// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "./AuthProvider";
import { RequireAuth } from "./RequireAuth";

// Every Supabase call is a mock. The provider's real listener is driven by `emit`, as supabase-js would.
const mock = vi.hoisted(() => ({
  auth: {
    onAuthStateChange: vi.fn(),
    signOut: vi.fn(),
    mfa: {
      getAuthenticatorAssuranceLevel: vi.fn(),
      listFactors: vi.fn(),
      challenge: vi.fn(),
      verify: vi.fn(),
    },
  },
}));

vi.mock("../lib/supabase", () => ({
  supabaseConfig: { url: "https://mock-project.supabase.test", publishableKey: "sb_publishable_test" },
  supabase: { auth: mock.auth },
}));

type Emit = (event: string, session: Session | null) => void;
let emit: Emit;

const USER = "11111111-1111-4111-8111-111111111111";
const session = { access_token: "test-token", user: { id: USER, email: "member@example.test" } } as unknown as Session;

afterEach(cleanup);

beforeEach(() => {
  vi.resetAllMocks();
  mock.auth.onAuthStateChange.mockImplementation((callback: Emit) => {
    emit = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  mock.auth.signOut.mockResolvedValue({ error: null });
  setLevels("aal1", "aal2");
  mock.auth.mfa.listFactors.mockResolvedValue({ data: { totp: [] }, error: null });
});

function setLevels(currentLevel: string, nextLevel: string) {
  mock.auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
    data: { currentLevel, nextLevel, currentAuthenticationMethods: [] },
    error: null,
  });
}

function withTotpFactor() {
  mock.auth.mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: "factor-1" }] }, error: null });
  mock.auth.mfa.challenge.mockResolvedValue({ data: { id: "challenge-1" }, error: null });
}

function renderApp() {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={["/account-settings"]}>
        <Routes>
          <Route path="/account-settings" element={<RequireAuth><p>Account content</p></RequireAuth>} />
          <Route
            path="/auth"
            element={
              <>
                <p>Sign-in page</p>
                <Link to="/account-settings">Open account</Link>
              </>
            }
          />
          <Route path="/" element={<p>Home page</p>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

function signIn() {
  act(() => emit("INITIAL_SESSION", session));
}

function codeInput(): HTMLInputElement {
  return screen.getByLabelText("Authenticator code") as HTMLInputElement;
}

function typeCode(value: string) {
  fireEvent.change(codeInput(), { target: { value } });
}

describe("second-factor gate after sign-in", () => {
  it("opens the protected page straight away for a user with no TOTP factor", async () => {
    renderApp();
    signIn();
    expect(await screen.findByText("Account content")).toBeTruthy();
    expect(mock.auth.mfa.challenge).not.toHaveBeenCalled();
    expect(screen.queryByText("Confirm it is you")).toBeNull();
  });

  it("skips the factor lookup when the session is already aal2", async () => {
    setLevels("aal2", "aal2");
    renderApp();
    signIn();
    expect(await screen.findByText("Account content")).toBeTruthy();
    expect(mock.auth.mfa.listFactors).not.toHaveBeenCalled();
  });

  it("shows the TOTP challenge while the aal1 session has a verified TOTP factor", async () => {
    withTotpFactor();
    renderApp();
    signIn();
    expect(await screen.findByRole("heading", { name: "Confirm it is you" })).toBeTruthy();
    expect(screen.queryByText("Account content")).toBeNull();
    expect(codeInput().inputMode).toBe("numeric");
    expect(codeInput().autocomplete).toBe("one-time-code");
  });

  it("passes the challenge once the code verifies and supabase-js reports MFA_CHALLENGE_VERIFIED", async () => {
    withTotpFactor();
    mock.auth.mfa.verify.mockResolvedValue({ data: {}, error: null });
    renderApp();
    signIn();
    await screen.findByRole("heading", { name: "Confirm it is you" });

    typeCode("123456");
    fireEvent.click(screen.getByRole("button", { name: "Verify and continue" }));

    await vi.waitFor(() =>
      expect(mock.auth.mfa.verify).toHaveBeenCalledWith({
        factorId: "factor-1",
        challengeId: "challenge-1",
        code: "123456",
      }),
    );
    expect(mock.auth.mfa.challenge).toHaveBeenCalledWith({ factorId: "factor-1" });
    act(() => emit("MFA_CHALLENGE_VERIFIED", { ...session, access_token: "aal2-token" } as Session));
    expect(await screen.findByText("Account content")).toBeTruthy();
  });

  it("keeps the challenge and names the next step when the code is wrong", async () => {
    withTotpFactor();
    mock.auth.mfa.verify.mockResolvedValue({ data: null, error: { status: 400, message: "invalid" } });
    renderApp();
    signIn();
    await screen.findByRole("heading", { name: "Confirm it is you" });

    typeCode("000000");
    fireEvent.click(screen.getByRole("button", { name: "Verify and continue" }));

    expect(
      await screen.findByText(
        "That code did not work. Enter the code your authenticator app shows now, then try again.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("Account content")).toBeNull();
  });

  it("tells the person to wait when the code check is rate limited", async () => {
    withTotpFactor();
    mock.auth.mfa.verify.mockResolvedValue({ data: null, error: { status: 429, message: "slow down" } });
    renderApp();
    signIn();
    await screen.findByRole("heading", { name: "Confirm it is you" });

    typeCode("000000");
    fireEvent.click(screen.getByRole("button", { name: "Verify and continue" }));

    expect(await screen.findByText(/Too many attempts for now/)).toBeTruthy();
  });

  it("says the check could not start and does not send a code when the challenge fails", async () => {
    withTotpFactor();
    mock.auth.mfa.challenge.mockResolvedValue({ data: null, error: { message: "offline" } });
    renderApp();
    signIn();
    await screen.findByRole("heading", { name: "Confirm it is you" });

    typeCode("123456");
    fireEvent.click(screen.getByRole("button", { name: "Verify and continue" }));

    expect(await screen.findByText("We could not start the check. Wait a moment, then try again.")).toBeTruthy();
    expect(mock.auth.mfa.verify).not.toHaveBeenCalled();
  });

  it("rejects a code that is not six digits before any request is made", async () => {
    withTotpFactor();
    renderApp();
    signIn();
    await screen.findByRole("heading", { name: "Confirm it is you" });

    typeCode("123");
    fireEvent.blur(codeInput());

    expect(await screen.findByText("Enter all six digits from your authenticator app.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Verify and continue" }));
    expect(mock.auth.mfa.verify).not.toHaveBeenCalled();
    expect(mock.auth.mfa.challenge).not.toHaveBeenCalled();
  });

  it("shows a retry state, not the page, when the check fails, and the retry clears it", async () => {
    mock.auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValueOnce({
      data: null,
      error: { message: "offline" },
    });
    renderApp();
    signIn();

    expect(await screen.findByRole("heading", { name: "We could not check your sign-in" })).toBeTruthy();
    expect(screen.queryByText("Account content")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Account content")).toBeTruthy();
  });

  it("ends the session from the challenge and sends the person home, as any deliberate sign-out does", async () => {
    withTotpFactor();
    renderApp();
    signIn();
    await screen.findByRole("heading", { name: "Confirm it is you" });

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await vi.waitFor(() => expect(mock.auth.signOut).toHaveBeenCalledTimes(1));
    act(() => emit("SIGNED_OUT", null));

    expect(await screen.findByText("Home page")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Confirm it is you" })).toBeNull();
  });

  it("checks once per user, so a repeat SIGNED_IN from another tab does not re-challenge", async () => {
    renderApp();
    signIn();
    expect(await screen.findByText("Account content")).toBeTruthy();

    act(() => emit("SIGNED_IN", session));
    await act(async () => undefined);
    expect(mock.auth.mfa.getAuthenticatorAssuranceLevel).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Account content")).toBeTruthy();
  });

  it("runs the check again after a sign-out and a new sign-in", async () => {
    renderApp();
    signIn();
    expect(await screen.findByText("Account content")).toBeTruthy();

    act(() => emit("SIGNED_OUT", null));
    expect(await screen.findByText("Sign-in page")).toBeTruthy();

    withTotpFactor();
    act(() => emit("SIGNED_IN", session));
    fireEvent.click(screen.getByRole("link", { name: "Open account" }));

    expect(await screen.findByRole("heading", { name: "Confirm it is you" })).toBeTruthy();
    expect(mock.auth.mfa.getAuthenticatorAssuranceLevel).toHaveBeenCalledTimes(2);
  });
});
