import { describe, expect, it } from "vitest";
import { DEFAULT_COMPANION_DOWNLOAD_URL, readCompanionDownloadUrl } from "./companion";

describe("readCompanionDownloadUrl", () => {
  it("uses the default path when the build sets no value", () => {
    expect(readCompanionDownloadUrl({})).toBe(DEFAULT_COMPANION_DOWNLOAD_URL);
    expect(readCompanionDownloadUrl({ VITE_COMPANION_DOWNLOAD_URL: "   " })).toBe(DEFAULT_COMPANION_DOWNLOAD_URL);
  });

  it("accepts an https release host from build config", () => {
    expect(readCompanionDownloadUrl({ VITE_COMPANION_DOWNLOAD_URL: "https://downloads.example.test/ocade.dmg" })).toBe(
      "https://downloads.example.test/ocade.dmg",
    );
  });

  it("accepts a same-origin path", () => {
    expect(readCompanionDownloadUrl({ VITE_COMPANION_DOWNLOAD_URL: "/files/companion" })).toBe("/files/companion");
  });

  it("falls back for plain http, protocol-relative and malformed values", () => {
    for (const value of ["http://downloads.example.test/x", "//evil.example.test/x", "/\\evil", "not a url"]) {
      expect(readCompanionDownloadUrl({ VITE_COMPANION_DOWNLOAD_URL: value })).toBe(DEFAULT_COMPANION_DOWNLOAD_URL);
    }
  });
});
