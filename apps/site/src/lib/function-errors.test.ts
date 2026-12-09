import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { describeFunctionFailure, describePairingCodeFailure } from "./function-errors";

const httpError = (status: number) => new FunctionsHttpError(new Response(null, { status }));

describe("describePairingCodeFailure", () => {
  it("reports a missing RPC as not connected, with no code issued", () => {
    expect(describePairingCodeFailure({ code: "PGRST202", message: "not found" })).toBe(
      "Pairing is not connected yet. The pairing code service is not set up on this project, so no code was issued.",
    );
    expect(describePairingCodeFailure({ code: "42883", message: "function does not exist" })).toMatch(
      /^Pairing is not connected yet\./,
    );
  });

  it("asks for a fresh sign-in when the RPC refuses the caller", () => {
    expect(describePairingCodeFailure({ code: "42501", message: "Authentication required" })).toBe(
      "Pairing was refused because your sign-in was not accepted. Sign in again and retry. No code was issued.",
    );
  });

  it("reports any other database error with its message and no claim of a code", () => {
    expect(describePairingCodeFailure(new Error("Could not issue a pairing code"))).toBe(
      "Pairing failed. Could not get a pairing code. Could not issue a pairing code. No code was issued.",
    );
  });
});

describe("describeFunctionFailure", () => {
  it("reports a 404 from the gateway as not connected, claiming nothing changed", () => {
    expect(describeFunctionFailure("Pairing", "ocade-device-pair", httpError(404))).toBe(
      "Pairing is not connected yet. The ocade-device-pair service is not deployed, so nothing was changed.",
    );
  });

  it("reports a network failure as not connected, without claiming nothing changed", () => {
    const message = describeFunctionFailure("Account deletion", "ocade-account-delete", new FunctionsFetchError({}));
    expect(message).toMatch(/^Account deletion is not connected yet\./);
    expect(message).not.toMatch(/nothing was changed/i);
  });

  it("treats a relay failure the same way as a network failure", () => {
    expect(describeFunctionFailure("Tasks", "ocade-device-tasks", new FunctionsRelayError({}))).toMatch(
      /^Tasks is not connected yet\./,
    );
  });

  it("asks the user to sign in again on a 401", () => {
    expect(describeFunctionFailure("Account deletion", "ocade-account-delete", httpError(401))).toBe(
      "Account deletion was refused because your sign-in was not accepted. Sign in again and retry.",
    );
  });

  it("reports other HTTP errors with their status and makes no claim about state", () => {
    const message = describeFunctionFailure("Account deletion", "ocade-account-delete", httpError(500));
    expect(message).toBe("Account deletion failed. The ocade-account-delete service returned an error (status 500).");
  });

  it("passes through the message of an ordinary error", () => {
    expect(describeFunctionFailure("Pairing", "ocade-device-pair", new Error("boom"))).toBe("Pairing failed. boom");
  });

  it("uses a generic message for a non-error value", () => {
    expect(describeFunctionFailure("Pairing", "ocade-device-pair", "oops")).toBe(
      "Pairing failed. Something went wrong. Try again.",
    );
  });
});
