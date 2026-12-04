import { describe, expect, it } from "vitest";

import { getNestedValue, setNestedValue } from "./nested";

describe("nested configuration values", () => {
  it("updates a nested value without changing the source", () => {
    const original = { model: { temperature: 0.5 } };
    const updated = setNestedValue(original, "model.temperature", 0.8);
    expect(getNestedValue(updated, "model.temperature")).toBe(0.8);
    expect(original.model.temperature).toBe(0.5);
    expect(setNestedValue({}, "tools.browser.enabled", true)).toEqual({ tools: { browser: { enabled: true } } });
  });

  it.each(["__proto__.__ocade_probe", "constructor.prototype.__ocade_probe", "tools.__proto__.__ocade_probe"])(
    "rejects a prototype path before modifying any object: %s",
    (path) => {
      const original = { tools: {} };
      try {
        expect(() => setNestedValue(original, path, true)).toThrow(/prototype/i);
        expect(Object.hasOwn(Object.prototype, "__ocade_probe")).toBe(false);
        expect(original).toEqual({ tools: {} });
      } finally {
        Reflect.deleteProperty(Object.prototype, "__ocade_probe");
      }
    },
  );

  it("does not read inherited values", () => {
    const original = Object.create({ inherited: { value: "outside configuration" } });
    expect(getNestedValue(original, "inherited.value")).toBeUndefined();
    expect(getNestedValue({}, "constructor.prototype")).toBeUndefined();
  });
});
