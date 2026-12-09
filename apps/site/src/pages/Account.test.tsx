// @vitest-environment jsdom
import { FunctionsHttpError } from "@supabase/supabase-js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FUNCTION_ACCOUNT_DELETE } from "../lib/contracts";
import { Account } from "./Account";

const fake = vi.hoisted(() => ({
  auth: { ready: true, session: null as unknown, configured: true },
  client: {
    auth: { signOut: vi.fn() },
    functions: { invoke: vi.fn() },
  },
}));

vi.mock("../auth/AuthProvider", () => ({ useAuth: () => fake.auth }));
vi.mock("../lib/supabase", () => ({ supabase: fake.client }));

function renderAccount() {
  return render(
    <MemoryRouter initialEntries={["/account"]}>
      <Routes>
        <Route path="/account" element={<Account />} />
        <Route path="/" element={<p>HOME PAGE</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function confirmAndDelete(text: string) {
  fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: text } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
  });
}

beforeEach(() => {
  fake.auth = { ready: true, session: { user: { email: "member@example.test" } }, configured: true };
  fake.client.auth.signOut.mockReset().mockResolvedValue({ error: null });
  fake.client.functions.invoke.mockReset();
});

afterEach(cleanup);

describe("Account", () => {
  it("shows the signed-in address", () => {
    renderAccount();
    expect(screen.getByText("member@example.test")).toBeTruthy();
  });

  it("keeps the delete button disabled until DELETE is typed exactly", () => {
    renderAccount();
    const button = screen.getByRole("button", { name: "Delete my account" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: "delete" } });
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: "DELETE" } });
    expect(button.disabled).toBe(false);
  });

  it("signs out of this device from the sign-out button", async () => {
    renderAccount();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    });
    expect(fake.client.auth.signOut).toHaveBeenCalledWith();
    expect(await screen.findByText("HOME PAGE")).toBeTruthy();
  });

  it("falls back to a local sign-out when the global one fails", async () => {
    fake.client.auth.signOut.mockResolvedValueOnce({ error: new Error("offline") }).mockResolvedValueOnce({ error: null });
    renderAccount();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    });
    expect(fake.client.auth.signOut).toHaveBeenLastCalledWith({ scope: "local" });
  });

  it("deletes the account, signs out locally and leaves the page once the server confirms", async () => {
    fake.client.functions.invoke.mockResolvedValue({ data: { deleted: true }, error: null });
    renderAccount();
    await confirmAndDelete("DELETE");

    expect(fake.client.functions.invoke).toHaveBeenCalledWith(FUNCTION_ACCOUNT_DELETE, {
      body: { confirmation: "DELETE" },
    });
    expect(fake.client.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(await screen.findByText("HOME PAGE")).toBeTruthy();
  });

  it("says deletion is not connected yet and keeps the user signed in when the function is not deployed", async () => {
    fake.client.functions.invoke.mockResolvedValue({
      data: null,
      error: new FunctionsHttpError(new Response(null, { status: 404 })),
    });
    renderAccount();
    await confirmAndDelete("DELETE");

    expect(screen.getByRole("alert").textContent).toBe(
      "Account deletion is not connected yet. The ocade-account-delete service is not deployed, so nothing was changed.",
    );
    expect(fake.client.auth.signOut).not.toHaveBeenCalled();
    expect(screen.queryByText("HOME PAGE")).toBeNull();
  });

  it("does not treat a success without deleted: true as a deletion", async () => {
    fake.client.functions.invoke.mockResolvedValue({ data: { deleted: false }, error: null });
    renderAccount();
    await confirmAndDelete("DELETE");

    expect(screen.getByRole("alert").textContent).toBe(
      "Account deletion was not confirmed by the server, so you are still signed in.",
    );
    expect(fake.client.auth.signOut).not.toHaveBeenCalled();
  });

  it("shows an error and stays put when the server rejects the request", async () => {
    fake.client.functions.invoke.mockResolvedValue({
      data: null,
      error: new FunctionsHttpError(new Response(null, { status: 500 })),
    });
    renderAccount();
    await confirmAndDelete("DELETE");

    expect(screen.getByRole("alert").textContent).toBe(
      "Account deletion failed. The ocade-account-delete service returned an error (status 500).",
    );
    expect(fake.client.auth.signOut).not.toHaveBeenCalled();
  });
});
