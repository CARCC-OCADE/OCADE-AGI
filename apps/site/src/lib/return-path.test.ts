import { describe, expect, it } from "vitest";
import { readReturnPath, rememberReturnPath } from "./return-path";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    clear: () => data.clear(),
    key: () => null,
    get length() {
      return data.size;
    },
  } as Storage;
}

describe("return path", () => {
  it("round-trips a same-origin path through the OAuth redirect", () => {
    const storage = memoryStorage();
    rememberReturnPath("/task", storage);
    expect(readReturnPath(storage)).toBe("/task");
    expect(readReturnPath(storage)).toBe("/task");
  });

  it("never stores an off-site target", () => {
    const storage = memoryStorage();
    rememberReturnPath("https://evil.example.test", storage);
    expect(readReturnPath(storage)).toBe("/account-settings");
  });

  it("falls back when nothing was remembered", () => {
    expect(readReturnPath(memoryStorage())).toBe("/account-settings");
  });
});
