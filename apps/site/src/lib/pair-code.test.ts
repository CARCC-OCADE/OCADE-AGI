import { describe, expect, it } from "vitest";
import { normalizePairCode } from "./pair-code";

describe("normalizePairCode", () => {
  it("accepts six digits as typed", () => {
    expect(normalizePairCode("482915")).toBe("482915");
  });

  it("ignores spaces and dashes pasted from the companion", () => {
    expect(normalizePairCode("482 915")).toBe("482915");
    expect(normalizePairCode(" 482-915 ")).toBe("482915");
  });

  it.each(["", "12345", "1234567", "12345a", "abcdef", "12 34 5"])("rejects %j", (input) => {
    expect(normalizePairCode(input)).toBeNull();
  });
});
