// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mfa = vi.hoisted(() => ({
  listFactors: vi.fn(),
  enroll: vi.fn(),
  challenge: vi.fn(),
  verify: vi.fn(),
  unenroll: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({ supabaseConfig: null, supabase: { auth: { mfa } } }));

import { TwoFactor } from "./TwoFactor";

function mount() {
  return render(
    <MemoryRouter>
      <TwoFactor />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  Object.values(mfa).forEach((fn) => fn.mockReset());
  mfa.unenroll.mockResolvedValue({ data: {}, error: null });
});
afterEach(cleanup);

describe("TwoFactor page", () => {
  it("enrols: scan, enter code, verified", async () => {
    mfa.listFactors
      .mockResolvedValueOnce({ data: { totp: [] }, error: null })
      .mockResolvedValueOnce({ data: { totp: [{ id: "f1", friendly_name: "Phone" }] }, error: null });
    mfa.enroll.mockResolvedValue({ data: { id: "f1", totp: { qr_code: "data:image/svg+xml;utf8,<svg/>", secret: "SECRETKEY" } }, error: null });
    mfa.challenge.mockResolvedValue({ data: { id: "ch" }, error: null });
    mfa.verify.mockResolvedValue({ data: {}, error: null });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Set up authenticator" }));
    await screen.findByText("SECRETKEY");
    fireEvent.change(screen.getByLabelText("Authenticator code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and turn on" }));
    await screen.findByText(/Two-step sign-in is on/);
    expect(mfa.verify).toHaveBeenCalledWith({ factorId: "f1", challengeId: "ch", code: "123456" });
    expect(await screen.findByText("Phone", { exact: false })).toBeTruthy();
  });

  it("shows a field error for a short code and sends nothing", async () => {
    mfa.listFactors.mockResolvedValue({ data: { totp: [] }, error: null });
    mfa.enroll.mockResolvedValue({ data: { id: "f1", totp: { qr_code: "data:,", secret: "K" } }, error: null });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Set up authenticator" }));
    await screen.findByLabelText("Authenticator code");
    fireEvent.change(screen.getByLabelText("Authenticator code"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and turn on" }));
    expect(await screen.findByText(/all six digits/)).toBeTruthy();
    expect(mfa.challenge).not.toHaveBeenCalled();
  });

  it("cancel drops the unconfirmed factor", async () => {
    mfa.listFactors.mockResolvedValue({ data: { totp: [] }, error: null });
    mfa.enroll.mockResolvedValue({ data: { id: "f7", totp: { qr_code: "data:,", secret: "K" } }, error: null });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Set up authenticator" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: "f7" }));
  });

  it("removes an authenticator after a second click", async () => {
    mfa.listFactors
      .mockResolvedValueOnce({ data: { totp: [{ id: "f1", friendly_name: "Phone" }] }, error: null })
      .mockResolvedValueOnce({ data: { totp: [] }, error: null });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    expect(mfa.unenroll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove authenticator" }));
    await screen.findByText(/is off/);
    expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: "f1" });
  });

  it("explains when removal needs a fresh sign-in", async () => {
    mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: "f1", friendly_name: null }] }, error: null });
    mfa.unenroll.mockResolvedValue({ data: null, error: { code: "insufficient_aal", status: 401 } });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove authenticator" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Sign in again/);
  });
});
