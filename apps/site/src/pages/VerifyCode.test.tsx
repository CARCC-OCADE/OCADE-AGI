// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider";
import { RequireAuth } from "../auth/RequireAuth";
import { VerifyCode } from "./VerifyCode";

// Each Supabase call is a mock. verifyOtp's success emits SIGNED_IN through the real listener, as supabase-js does.
const mock = vi.hoisted(() => ({
  auth: {
    onAuthStateChange: vi.fn(),
    verifyOtp: vi.fn(),
    signInWithOtp: vi.fn(),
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
const EMAIL = "member@example.test";
const session = { access_token: "test-token", user: { id: USER, email: EMAIL } } as unknown as Session;

afterEach(cleanup);

beforeEach(() => {
  vi.resetAllMocks();
  mock.auth.onAuthStateChange.mockImplementation((callback: Emit) => {
    emit = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  mock.auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
    data: { currentLevel: "aal1", nextLevel: "aal1", currentAuthenticationMethods: [] },
    error: null,
  });
  mock.auth.mfa.listFactors.mockResolvedValue({ data: { totp: [] }, error: null });
  // A correct code stores the session and emits SIGNED_IN before verifyOtp resolves, as supabase-js does.
  mock.auth.verifyOtp.mockImplementation(async () => {
    emit("SIGNED_IN", session);
    return { data: { session, user: session.user }, error: null };
  });
});

function renderVerify(state: { email: string; from: string } | null = { email: EMAIL, from: "/account-settings" }) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[{ pathname: "/auth/verify", state }]}>
        <Routes>
          <Route path="/auth/verify" element={<VerifyCode />} />
          <Route path="/account-settings" element={<RequireAuth><p>Account content</p></RequireAuth>} />
          <Route path="/" element={<p>Home page</p>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

function codeInput(): HTMLInputElement {
  return screen.getByLabelText("Six-digit code") as HTMLInputElement;
}

function submitCode(value: string) {
  fireEvent.change(codeInput(), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Verify code" }));
}

describe("email code entry", () => {
  it("labels the code field for number entry and one-time autofill, and offers the link as a fallback", () => {
    renderVerify();
    expect(codeInput().inputMode).toBe("numeric");
    expect(codeInput().autocomplete).toBe("one-time-code");
    expect(codeInput().maxLength).toBe(6);
    expect(screen.getByText(/You can also open the sign-in link in that email\./)).toBeTruthy();
  });

  it("points a person with no email in progress back to the email step", () => {
    renderVerify(null);
    expect(screen.getByText("To get a code, first enter your email address.")).toBeTruthy();
    expect(screen.queryByLabelText("Six-digit code")).toBeNull();
  });

  it("rejects a code that is not six digits before any request is made", async () => {
    renderVerify();
    fireEvent.change(codeInput(), { target: { value: "12345" } });
    fireEvent.blur(codeInput());
    expect(await screen.findByText("Enter all six digits from the email.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Verify code" }));
    expect(mock.auth.verifyOtp).not.toHaveBeenCalled();
  });

  it("verifies the typed code as an email OTP and opens the protected page when no TOTP factor exists", async () => {
    renderVerify();
    submitCode("123456");

    expect(await screen.findByText("Account content")).toBeTruthy();
    expect(mock.auth.verifyOtp).toHaveBeenCalledWith({ email: EMAIL, token: "123456", type: "email" });
    expect(mock.auth.mfa.challenge).not.toHaveBeenCalled();
  });

  it("holds the person on the TOTP challenge after a correct email code when a TOTP factor exists", async () => {
    mock.auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: "aal1", nextLevel: "aal2", currentAuthenticationMethods: [] },
      error: null,
    });
    mock.auth.mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: "factor-1" }] }, error: null });
    renderVerify();
    submitCode("123456");

    expect(await screen.findByRole("heading", { name: "Confirm it is you" })).toBeTruthy();
    expect(screen.queryByText("Account content")).toBeNull();
  });

  it("names the next step when the code is wrong", async () => {
    mock.auth.verifyOtp.mockResolvedValue({ data: null, error: { status: 403, message: "expired" } });
    renderVerify();
    submitCode("000000");

    expect(
      await screen.findByText(
        "That code did not work. Codes expire after a few minutes. Send a new code and try again.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("Account content")).toBeNull();
  });

  it("blames the connection, not the code, when the request cannot reach the server", async () => {
    mock.auth.verifyOtp.mockResolvedValue({ data: null, error: { status: 0, message: "fetch failed" } });
    renderVerify();
    submitCode("123456");

    expect(await screen.findByText("We could not check your code. Check your connection and try again.")).toBeTruthy();
  });

  it("re-enables the button when verification throws instead of returning an error", async () => {
    mock.auth.verifyOtp.mockRejectedValue(new TypeError("network down"));
    renderVerify();
    submitCode("123456");

    expect(await screen.findByText("We could not check your code. Check your connection and try again.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Verify code" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("asks the person to wait when verification is rate limited", async () => {
    mock.auth.verifyOtp.mockResolvedValue({ data: null, error: { status: 429, message: "slow down" } });
    renderVerify();
    submitCode("000000");

    expect(await screen.findByText(/Too many attempts for now/)).toBeTruthy();
  });
});
