import { describe, expect, it } from "vitest";
import { formatLastFour, maskApiKey } from "./key-mask";

describe("maskApiKey", () => {
  it("shows only the last four characters of a long key", () => {
    const masked = maskApiKey("sk-ant-api03-ABCDEFGH1234");
    expect(masked).toBe("••••••••1234");
    expect(masked).not.toContain("sk-ant");
    expect(masked).not.toContain("ABCDEFGH");
  });

  it("reveals nothing from a key too short to hide its tail", () => {
    expect(maskApiKey("abcd")).toBe("••••••••");
    expect(maskApiKey("abcdefghijk")).toBe("••••••••");
  });

  it("trims whitespace before masking", () => {
    expect(maskApiKey("   sk-test-0000-WXYZ   ")).toBe("••••••••WXYZ");
  });
});

describe("formatLastFour", () => {
  it("displays a server-provided suffix", () => {
    expect(formatLastFour("9f2c")).toBe("••••••••9f2c");
  });

  it("strips anything that is not a letter or digit and keeps at most four characters", () => {
    expect(formatLastFour("ab-cdefgh")).toBe("••••••••efgh");
  });

  it("falls back to dots alone when the server sends no usable suffix", () => {
    expect(formatLastFour("")).toBe("••••••••");
    expect(formatLastFour("--")).toBe("••••••••");
  });
});
