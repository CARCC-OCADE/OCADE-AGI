import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("notice styling", () => {
  const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
  it("uses the danger border only for role=alert notices", () => {
    const base = css.match(/\.notice \{[^}]*\}/)![0];
    expect(base).not.toContain("--danger");
    expect(css).toMatch(/\.notice\[role="alert"\] \{[^}]*border-color: var\(--danger\)/);
  });
});
