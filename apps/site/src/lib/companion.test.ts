import { describe, expect, it } from "vitest";
import { DEFAULT_COMPANION_DOWNLOAD_PATH, resolveCompanionDownload } from "./companion";

describe("resolveCompanionDownload", () => {
  it("uses the unpublished release path when nothing is configured", () => {
    expect(resolveCompanionDownload(undefined)).toEqual({ url: DEFAULT_COMPANION_DOWNLOAD_PATH, published: false });
    expect(resolveCompanionDownload("   ")).toEqual({ url: DEFAULT_COMPANION_DOWNLOAD_PATH, published: false });
  });

  it("names the default under ocade-releases", () => {
    expect(DEFAULT_COMPANION_DOWNLOAD_PATH).toBe("/ocade-releases/companion/latest");
  });

  it("uses a configured https URL and marks it published", () => {
    expect(resolveCompanionDownload(" https://downloads.example.test/ocade-companion.zip ")).toEqual({
      url: "https://downloads.example.test/ocade-companion.zip",
      published: true,
    });
  });

  it.each(["http://downloads.example.test/c.zip", "javascript:alert(1)", "not a url"])(
    "ignores the unsafe or invalid value %j and uses the default",
    (value) => {
      expect(resolveCompanionDownload(value)).toEqual({ url: DEFAULT_COMPANION_DOWNLOAD_PATH, published: false });
    },
  );
});
