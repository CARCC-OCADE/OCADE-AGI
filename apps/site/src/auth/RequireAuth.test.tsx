// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RequireAuth } from "./RequireAuth";

const auth = vi.hoisted(() => ({
  state: { ready: true, session: null as unknown, configured: true },
}));

vi.mock("./AuthProvider", () => ({
  useAuth: () => auth.state,
}));

function renderAt(path: string, guarded: ReactNode) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/private" element={<RequireAuth>{guarded}</RequireAuth>} />
        <Route path="/sign-in" element={<p>SIGN-IN PAGE</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  auth.state = { ready: true, session: null, configured: true };
});

afterEach(cleanup);

describe("RequireAuth", () => {
  it("shows a configuration notice instead of the page when the build has no Supabase settings", () => {
    auth.state = { ready: true, session: null, configured: false };
    renderAt("/private", <p>PRIVATE PAGE</p>);
    expect(screen.getByRole("alert").textContent).toContain("not configured for sign-in");
    expect(screen.queryByText("PRIVATE PAGE")).toBeNull();
  });

  it("waits for the initial session instead of redirecting", () => {
    auth.state = { ready: false, session: null, configured: true };
    renderAt("/private", <p>PRIVATE PAGE</p>);
    expect(screen.getByRole("status").textContent).toBe("Checking your session...");
    expect(screen.queryByText("SIGN-IN PAGE")).toBeNull();
    expect(screen.queryByText("PRIVATE PAGE")).toBeNull();
  });

  it("sends a signed-out user to sign-in", () => {
    renderAt("/private", <p>PRIVATE PAGE</p>);
    expect(screen.getByText("SIGN-IN PAGE")).toBeTruthy();
    expect(screen.queryByText("PRIVATE PAGE")).toBeNull();
  });

  it("renders the guarded page for a signed-in user", () => {
    auth.state = { ready: true, session: { user: { email: "member@example.test" } }, configured: true };
    renderAt("/private", <p>PRIVATE PAGE</p>);
    expect(screen.getByText("PRIVATE PAGE")).toBeTruthy();
    expect(screen.queryByText("SIGN-IN PAGE")).toBeNull();
  });
});
