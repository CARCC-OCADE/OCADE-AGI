import { describe, expect, it } from "vitest";
import { safeFileUrl, safeReturnPath, safeStorageFileUrl } from "./safe-url";

const STORAGE_ORIGIN = "https://project.supabase.test";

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

describe("safeStorageFileUrl", () => {
  it("keeps https links on the configured storage origin", () => {
    const url = `${STORAGE_ORIGIN}/storage/v1/object/public/reports/a.pdf`;
    expect(safeStorageFileUrl(url, STORAGE_ORIGIN)).toBe(url);
  });

  it("rejects a foreign https host even though it is https", () => {
    expect(safeStorageFileUrl("https://evil.example.test/a.pdf", STORAGE_ORIGIN)).toBeNull();
  });

  it("rejects a host that only shares a prefix or suffix with the storage origin", () => {
    expect(safeStorageFileUrl("https://project.supabase.test.evil.example.test/a.pdf", STORAGE_ORIGIN)).toBeNull();
    expect(safeStorageFileUrl("https://evilproject.supabase.test/a.pdf", STORAGE_ORIGIN)).toBeNull();
  });

  it("rejects a storage-origin link that is not https", () => {
    expect(safeStorageFileUrl("http://project.supabase.test/a.pdf", STORAGE_ORIGIN)).toBeNull();
  });

  it("renders no file link when the build has no storage origin", () => {
    expect(safeStorageFileUrl(`${STORAGE_ORIGIN}/a.pdf`, null)).toBeNull();
  });
});

describe("safeReturnPath", () => {
  it("keeps same-origin paths, with their query and fragment", () => {
    expect(safeReturnPath("/task")).toBe("/task");
    expect(safeReturnPath("/task?tab=2#top")).toBe("/task?tab=2#top");
  });

  it.each([
    undefined,
    "https://evil.example.test",
    "//evil.example.test",
    "/\\evil.example.test",
    "/\t/evil.example.test",
    "/\n/evil.example.test",
    "/\r/evil.example.test",
    "/\t\\evil.example.test",
    "/\t//evil.example.test",
    "task",
    42,
  ])("falls back for %j", (from) => {
    expect(safeReturnPath(from)).toBe("/account");
  });
});
