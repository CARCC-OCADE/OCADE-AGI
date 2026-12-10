// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../auth/AuthProvider";
import { SignIn } from "./SignIn";
import { VerifyCode } from "./VerifyCode";

const mock = vi.hoisted(() => ({
  auth: {
    onAuthStateChange: vi.fn(),
    signInWithOAuth: vi.fn(),
    signInWithOtp: vi.fn(),
  },
}));

vi.mock("../lib/supabase", () => ({
  supabaseConfig: { url: "https://mock-project.supabase.test", publishableKey: "sb_publishable_test" },
  supabase: { auth: mock.auth },
}));

afterEach(cleanup);

beforeEach(() => {
  vi.resetAllMocks();
  // No session is ever emitted here, so the provider stays signed out and the page renders its forms.
  mock.auth.onAuthStateChange.mockImplementation(() => ({ data: { subscription: { unsubscribe: vi.fn() } } }));
  mock.auth.signInWithOAuth.mockResolvedValue({ data: { provider: "google", url: null }, error: null });
  mock.auth.signInWithOtp.mockResolvedValue({ data: {}, error: null });
});

function renderSignIn() {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={["/auth"]}>
        <Routes>
          <Route path="/auth" element={<SignIn />} />
          <Route path="/auth/verify" element={<VerifyCode />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

describe("sign-in page", () => {
  it("keeps Google sign-in as an OAuth redirect back to the callback page", async () => {
    renderSignIn();
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    await vi.waitFor(() =>
      expect(mock.auth.signInWithOAuth).toHaveBeenCalledWith({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      }),
    );
    expect(mock.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("sends an email code and opens the code step with the address", async () => {
    renderSignIn();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: " member@example.test " } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in code" }));

    expect(await screen.findByRole("heading", { name: "Enter your code" })).toBeTruthy();
    expect(screen.getByText(/member@example\.test/)).toBeTruthy();
    expect(mock.auth.signInWithOtp).toHaveBeenCalledWith({ email: "member@example.test" });
  });

  it("does not send anything for an address that is not an email, and says what to type", async () => {
    renderSignIn();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "member at example" } });
    fireEvent.blur(screen.getByLabelText("Email address"));

    expect(await screen.findByText("Enter an email address like name@example.com.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in code" }));
    expect(mock.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("stays on the form and says what to do when the code cannot be sent", async () => {
    mock.auth.signInWithOtp.mockResolvedValue({ data: null, error: { message: "rate limited" } });
    renderSignIn();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "member@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in code" }));

    expect(await screen.findByText("We could not send a code. Check the address and try again.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
  });

  it("shows a recovery message and re-enables the button when sending the code throws", async () => {
    mock.auth.signInWithOtp.mockRejectedValue(new TypeError("network down"));
    renderSignIn();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "member@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in code" }));

    expect(await screen.findByText("We could not send a code. Check the address and try again.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Email me a sign-in code" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
