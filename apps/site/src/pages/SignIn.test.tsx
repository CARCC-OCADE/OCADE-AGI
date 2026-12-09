// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignIn } from "./SignIn";

const fake = vi.hoisted(() => ({
  auth: { ready: true, session: null as unknown, configured: true },
  client: {
    auth: {
      signInWithOAuth: vi.fn(),
      signInWithOtp: vi.fn(),
    },
  },
}));

vi.mock("../auth/AuthProvider", () => ({ useAuth: () => fake.auth }));
vi.mock("../lib/supabase", () => ({ supabase: fake.client }));

function renderSignIn(initialState?: unknown) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/sign-in", state: initialState }]}>
      <Routes>
        <Route path="/sign-in" element={<SignIn />} />
        <Route path="/account" element={<p>ACCOUNT PAGE</p>} />
        <Route path="/task" element={<p>TASK PAGE</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  fake.auth = { ready: true, session: null, configured: true };
  fake.client.auth.signInWithOAuth.mockReset().mockResolvedValue({ error: null });
  fake.client.auth.signInWithOtp.mockReset().mockResolvedValue({ error: null });
});

afterEach(cleanup);

describe("SignIn", () => {
  it("offers Google and an email sign-in link when signed out", () => {
    renderSignIn();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeTruthy();
    expect(screen.getByLabelText("Email address")).toBeTruthy();
  });

  it("says sign-in is unavailable when the build has no Supabase settings", () => {
    fake.auth = { ready: true, session: null, configured: false };
    renderSignIn();
    expect(screen.getByRole("alert").textContent).toBe(
      "Sign-in is unavailable because the site is missing its public Supabase settings.",
    );
    expect(screen.queryByRole("button", { name: "Continue with Google" })).toBeNull();
  });

  it("starts Google sign-in and returns to the account page by default", async () => {
    renderSignIn();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    });
    expect(fake.client.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/account` },
    });
  });

  it("returns to the page the user came from after Google sign-in", async () => {
    renderSignIn({ from: "/task" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    });
    expect(fake.client.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/task` },
    });
  });

  it("refuses to send a magic link without an address", async () => {
    renderSignIn();
    await act(async () => {
      fireEvent.submit(screen.getByRole("button", { name: "Email me a sign-in link" }).closest("form")!);
    });
    expect(screen.getByRole("alert").textContent).toBe("Enter the email address you use with OCADE.");
    expect(fake.client.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("sends a magic link to the trimmed address and confirms it", async () => {
    renderSignIn();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "  member@example.test " } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
    });
    expect(fake.client.auth.signInWithOtp).toHaveBeenCalledWith({
      email: "member@example.test",
      options: { emailRedirectTo: `${window.location.origin}/account` },
    });
    expect(screen.getByRole("status").textContent).toBe("Check your inbox for a sign-in link. It opens this site.");
  });

  it("shows the error when the magic link cannot be sent", async () => {
    fake.client.auth.signInWithOtp.mockResolvedValue({ error: new Error("Rate limit reached") });
    renderSignIn();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "member@example.test" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
    });
    expect(screen.getByRole("alert").textContent).toBe("Rate limit reached");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("redirects a signed-in user to the page they came from", () => {
    fake.auth = { ready: true, session: { user: { email: "member@example.test" } }, configured: true };
    renderSignIn({ from: "/task" });
    expect(screen.getByText("TASK PAGE")).toBeTruthy();
  });

  it("ignores an unsafe return path and falls back to the account page", () => {
    fake.auth = { ready: true, session: { user: { email: "member@example.test" } }, configured: true };
    renderSignIn({ from: "https://evil.example.test" });
    expect(screen.getByText("ACCOUNT PAGE")).toBeTruthy();
  });
});
