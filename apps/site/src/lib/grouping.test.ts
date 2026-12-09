import { describe, expect, it } from "vitest";
import { firstGroup, GROUP_SIZE } from "./grouping";

describe("firstGroup", () => {
  const items = Array.from({ length: 10 }, (_, index) => index);

  it("shows at most a group of seven until the rest are asked for", () => {
    expect(GROUP_SIZE).toBe(7);
    expect(firstGroup(items, false)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(firstGroup(items, true)).toEqual(items);
  });

  it("returns a copy, so the caller cannot change the source list", () => {
    const shown = firstGroup(items, true);
    shown.pop();
    expect(items).toHaveLength(10);
  });
});
