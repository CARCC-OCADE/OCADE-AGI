import { describe, expect, it } from "vitest";
import { PASSWORD_MIN_LENGTH, passwordProblem } from "./password";

describe("passwordProblem", () => {
  it("refuses one character under the minimum and accepts the minimum itself", () => {
    expect(passwordProblem("a".repeat(PASSWORD_MIN_LENGTH - 1))).toBe("Use at least 8 characters.");
    expect(passwordProblem("a".repeat(PASSWORD_MIN_LENGTH))).toBeNull();
  });

  it("counts a 72-byte password as allowed and a 73-byte one as too long", () => {
    expect(passwordProblem("a".repeat(72))).toBeNull();
    expect(passwordProblem("a".repeat(73))).toContain("at most 72 bytes");
  });

  it("measures the limit in bytes, so multi-byte characters count for more than one", () => {
    // Each of these is 3 bytes in UTF-8, so 25 of them are 75 bytes but only 25 characters.
    const value = "€".repeat(25);
    expect(value.length).toBe(25);
    expect(passwordProblem(value)).toContain("at most 72 bytes");
  });
});
