import { describe, expect, it } from "vitest";
import { safeFileUrl, safeReturnPath } from "./safe-url";

describe("safeFileUrl", () => {
  it("keeps https links", () => {
    expect(safeFileUrl("https://files.example.test/a.txt")).toBe("https://files.example.test/a.txt");
  });

  it.each(["javascript:alert(1)", "data:text/html,hi", "http://insecure.example.test/a", "not a url"])(
    "drops %j",
    (url) => {
      expect(safeFileUrl(url)).toBeNull();
    },
  );
});

describe("safeReturnPath", () => {
  it("keeps same-origin paths", () => {
    expect(safeReturnPath("/task")).toBe("/task");
  });

  it.each([
    undefined,
    "https://evil.example.test",
    "//evil.example.test",
    "/\\evil.example.test",
    // Browsers strip tab, LF and CR before parsing, so these resolve to another origin.
    "/\t/evil.example.test",
    "/\n/evil.example.test",
    "/\r\\evil.example.test",
    42,
  ])(
    "falls back for %j",
    (from) => {
      expect(safeReturnPath(from)).toBe("/account-settings");
    },
  );
});
