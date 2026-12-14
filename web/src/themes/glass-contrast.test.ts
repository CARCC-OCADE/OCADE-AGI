import { contrastRatio, mix, relativeLuminance } from "@ocade/shared";
import { describe, expect, it } from "vitest";

import { BUILTIN_THEMES } from "./presets";

// Glass is translucent, so text sits on the composite of the glass fill over
// the theme canvas, not on the raw canvas. The white-fill stops mirror
// `--glass-fill` in web/src/index.css (dark: 10% and 3%; light: 72% and 46%),
// and both stops are checked because the gradient runs between them. The text
// tiers mirror `--color-text-primary/secondary/tertiary` (the ink at the given
// alpha) for each mode. Keep these in step with index.css.
const GLASS_STOPS = { dark: [0.1, 0.03], light: [0.72, 0.46] } as const;
const TEXT_ALPHA = {
  dark: { primary: 1, secondary: 0.8, tertiary: 0.65 },
  light: { primary: 1, secondary: 0.92, tertiary: 0.9 },
} as const;
const WCAG_AA_TEXT = 4.5;
const LIGHT_CANVAS_LUMINANCE = 0.179;

describe("text on glass surfaces meets WCAG AA for every built-in theme", () => {
  it.each(Object.entries(BUILTIN_THEMES))("%s", (_name, theme) => {
    const canvas = theme.palette.background.hex;
    const ink = theme.palette.midground.hex;
    const mode = (relativeLuminance(canvas) ?? 0) > LIGHT_CANVAS_LUMINANCE ? "light" : "dark";

    for (const fill of GLASS_STOPS[mode]) {
      const glass = mix(canvas, "#ffffff", fill);
      for (const [tier, alpha] of Object.entries(TEXT_ALPHA[mode])) {
        const text = mix(glass, ink, alpha);
        const ratio = contrastRatio(text, glass);
        expect(ratio, `${tier} on glass ${glass}`).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
      }
    }
  });
});
