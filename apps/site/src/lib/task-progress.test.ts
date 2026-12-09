import { describe, expect, it } from "vitest";
import { isFinalDbStatus, parseProgressRow, statusFromDb } from "./task-progress";

describe("parseProgressRow", () => {
  it("accepts a well-formed row", () => {
    expect(parseProgressRow({ seq: 1, kind: "tool", text: "ran search" })).toEqual({
      seq: 1,
      kind: "tool",
      text: "ran search",
    });
  });

  it("drops rows with a bad seq, kind or text", () => {
    expect(parseProgressRow({ seq: 0, kind: "tool", text: "x" })).toBeNull();
    expect(parseProgressRow({ seq: 1.5, kind: "tool", text: "x" })).toBeNull();
    expect(parseProgressRow({ seq: "1", kind: "tool", text: "x" })).toBeNull();
    expect(parseProgressRow({ seq: 1, kind: "html", text: "x" })).toBeNull();
    expect(parseProgressRow({ seq: 1, kind: "message", text: "" })).toBeNull();
    expect(parseProgressRow({ seq: 1, kind: "message", text: "x".repeat(2001) })).toBeNull();
    expect(parseProgressRow({ seq: 1, kind: "message" })).toBeNull();
  });

  it("drops anything that is not an object", () => {
    expect(parseProgressRow(null)).toBeNull();
    expect(parseProgressRow("row")).toBeNull();
  });
});

describe("statusFromDb", () => {
  it("maps stored task statuses onto the page's statuses", () => {
    expect(statusFromDb("queued")).toBe("queued");
    expect(statusFromDb("claimed")).toBe("queued");
    expect(statusFromDb("running")).toBe("running");
    expect(statusFromDb("waiting")).toBe("paused");
    expect(statusFromDb("taken_over")).toBe("taken_over");
    expect(statusFromDb("stopped")).toBe("stopped");
    expect(statusFromDb("completed")).toBe("completed");
    expect(statusFromDb("failed")).toBe("failed");
    expect(statusFromDb("denied")).toBe("failed");
  });

  it("ignores statuses it does not know", () => {
    expect(statusFromDb("blocked")).toBeNull();
    expect(statusFromDb(undefined)).toBeNull();
  });

  it("treats only finished statuses as final", () => {
    expect(isFinalDbStatus("completed")).toBe(true);
    expect(isFinalDbStatus("denied")).toBe(true);
    expect(isFinalDbStatus("taken_over")).toBe(false);
    expect(isFinalDbStatus("running")).toBe(false);
  });
});
