import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { findSecondFactor } from "./second-factor";

type Levels = { currentLevel: string | null; nextLevel: string | null };

/** A client whose MFA calls answer with the given results. Only the MFA surface is faked. */
function clientWith(options: {
  levels?: { data: Levels | null; error: unknown };
  factors?: { data: { totp: { id: string }[] } | null; error: unknown };
}) {
  const getAuthenticatorAssuranceLevel = vi.fn(async () => options.levels ?? { data: null, error: null });
  const listFactors = vi.fn(async () => options.factors ?? { data: { totp: [] }, error: null });
  const client = { auth: { mfa: { getAuthenticatorAssuranceLevel, listFactors } } } as unknown as SupabaseClient;
  return { client, getAuthenticatorAssuranceLevel, listFactors };
}

const aal1WithFactors: Levels = { currentLevel: "aal1", nextLevel: "aal2" };

describe("findSecondFactor", () => {
  it("is clear for an aal2 session without looking up factors", async () => {
    const { client, listFactors } = clientWith({
      levels: { data: { currentLevel: "aal2", nextLevel: "aal2" }, error: null },
    });
    expect(await findSecondFactor(client)).toEqual({ status: "clear" });
    expect(listFactors).not.toHaveBeenCalled();
  });

  it("is clear for an aal1 user who has no verified factor, and never asks to enrol", async () => {
    const { client, listFactors } = clientWith({
      levels: { data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null },
    });
    expect(await findSecondFactor(client)).toEqual({ status: "clear" });
    expect(listFactors).not.toHaveBeenCalled();
  });

  it("is clear when a verified factor exists but it is not TOTP", async () => {
    const { client } = clientWith({
      levels: { data: aal1WithFactors, error: null },
      factors: { data: { totp: [] }, error: null },
    });
    expect(await findSecondFactor(client)).toEqual({ status: "clear" });
  });

  it("asks for a TOTP code when the aal1 session has a verified TOTP factor", async () => {
    const { client } = clientWith({
      levels: { data: aal1WithFactors, error: null },
      factors: { data: { totp: [{ id: "factor-1" }] }, error: null },
    });
    expect(await findSecondFactor(client)).toEqual({ status: "challenge", factorId: "factor-1" });
  });

  it("reports an error when the assurance level cannot be read, rather than letting the user through", async () => {
    const { client, listFactors } = clientWith({ levels: { data: null, error: new Error("offline") } });
    expect(await findSecondFactor(client)).toEqual({ status: "error" });
    expect(listFactors).not.toHaveBeenCalled();
  });

  it("reports an error when the factor list cannot be read", async () => {
    const { client } = clientWith({
      levels: { data: aal1WithFactors, error: null },
      factors: { data: null, error: new Error("offline") },
    });
    expect(await findSecondFactor(client)).toEqual({ status: "error" });
  });
});
