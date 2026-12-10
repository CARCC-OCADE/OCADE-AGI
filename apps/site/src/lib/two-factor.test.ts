import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  abandonEnrolment,
  BAD_CODE_MESSAGE,
  CODE_SHAPE_MESSAGE,
  confirmEnrolment,
  listTotp,
  RATE_LIMIT_MESSAGE,
  RECENT_SIGN_IN_MESSAGE,
  removeTotp,
  startEnrolment,
} from "./two-factor";

function client(mfa: Record<string, unknown>) {
  return { auth: { mfa } } as unknown as SupabaseClient;
}

describe("two-factor", () => {
  it("lists verified TOTP factors", async () => {
    const c = client({ listFactors: async () => ({ data: { totp: [{ id: "f1", friendly_name: "Phone" }] }, error: null }) });
    expect(await listTotp(c)).toEqual([{ id: "f1", friendlyName: "Phone" }]);
  });

  it("starts an enrolment and returns QR and key", async () => {
    const enroll = vi.fn(async () => ({ data: { id: "f2", totp: { qr_code: "data:image/svg+xml;utf8,<svg/>", secret: "ABCD" } }, error: null }));
    const e = await startEnrolment(client({ enroll }));
    expect(e).toEqual({ factorId: "f2", qrCode: "data:image/svg+xml;utf8,<svg/>", secret: "ABCD" });
    expect(enroll).toHaveBeenCalledWith(expect.objectContaining({ factorType: "totp" }));
  });

  it("rejects a code that is not six digits before any request", async () => {
    const challenge = vi.fn();
    await expect(confirmEnrolment(client({ challenge }), "f2", "12345")).rejects.toThrow(CODE_SHAPE_MESSAGE);
    expect(challenge).not.toHaveBeenCalled();
  });

  it("verifies through challenge then verify", async () => {
    const verify = vi.fn(async () => ({ data: {}, error: null }));
    const c = client({ challenge: async () => ({ data: { id: "ch1" }, error: null }), verify });
    await confirmEnrolment(c, "f2", "123456");
    expect(verify).toHaveBeenCalledWith({ factorId: "f2", challengeId: "ch1", code: "123456" });
  });

  it("maps a wrong code and a rate limit to recovery text", async () => {
    const wrong = client({ challenge: async () => ({ data: { id: "c" }, error: null }), verify: async () => ({ error: { status: 400 } }) });
    await expect(confirmEnrolment(wrong, "f", "123456")).rejects.toThrow(BAD_CODE_MESSAGE);
    const limited = client({ challenge: async () => ({ data: null, error: { status: 429 } }) });
    await expect(confirmEnrolment(limited, "f", "123456")).rejects.toThrow(RATE_LIMIT_MESSAGE);
  });

  it("removes a factor and explains insufficient_aal", async () => {
    const unenroll = vi.fn(async () => ({ data: {}, error: null }));
    await removeTotp(client({ unenroll }), "f1");
    expect(unenroll).toHaveBeenCalledWith({ factorId: "f1" });
    const aal1 = client({ unenroll: async () => ({ error: { code: "insufficient_aal", status: 401 } }) });
    await expect(removeTotp(aal1, "f1")).rejects.toThrow(RECENT_SIGN_IN_MESSAGE);
  });

  it("abandons an unconfirmed enrolment without throwing", async () => {
    const unenroll = vi.fn(async () => ({ error: { status: 500 } }));
    await expect(abandonEnrolment(client({ unenroll }), "f9")).resolves.toBeUndefined();
  });
});
