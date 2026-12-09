import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_ORIGIN, isOnSiteOrigin, readSiteOrigin } from "./origin";

describe("readSiteOrigin", () => {
  it("defaults to the production origin", () => {
    expect(readSiteOrigin({})).toBe("https://ocade.in");
    expect(readSiteOrigin({ VITE_SITE_ORIGIN: "  " })).toBe(DEFAULT_SITE_ORIGIN);
  });

  it("accepts an https origin and a loopback origin for local builds", () => {
    expect(readSiteOrigin({ VITE_SITE_ORIGIN: "https://preview.example.test/" })).toBe("https://preview.example.test");
    expect(readSiteOrigin({ VITE_SITE_ORIGIN: "http://127.0.0.1:4173" })).toBe("http://127.0.0.1:4173");
  });

  it("refuses remote plain http, paths, queries and malformed values", () => {
    for (const value of [
      "http://ocade.in",
      "https://ocade.in/account",
      "https://ocade.in/?x=1",
      "not a url",
    ]) {
      expect(readSiteOrigin({ VITE_SITE_ORIGIN: value })).toBe(DEFAULT_SITE_ORIGIN);
    }
  });

  it("compares the page origin exactly", () => {
    expect(isOnSiteOrigin("https://ocade.in", "https://ocade.in")).toBe(true);
    expect(isOnSiteOrigin("https://www.ocade.in", "https://ocade.in")).toBe(false);
    expect(isOnSiteOrigin("http://ocade.in", "https://ocade.in")).toBe(false);
  });
});
