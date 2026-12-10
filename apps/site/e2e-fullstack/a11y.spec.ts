import { expect, test, type Page } from "@playwright/test";
import { seedAndSignIn } from "./helpers/ui";

interface Focused {
  text: string;
  inHeader: boolean;
  outlineStyle: string;
  outlineWidth: number;
}

async function focused(page: Page): Promise<Focused> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const style = getComputedStyle(el);
    const fromLabel = el instanceof HTMLInputElement ? el.labels?.[0]?.textContent : undefined;
    return {
      text: (el.getAttribute("aria-label") ?? fromLabel ?? el.textContent ?? "").trim(),
      inHeader: el.closest("header") !== null,
      outlineStyle: style.outlineStyle,
      outlineWidth: Number.parseFloat(style.outlineWidth),
    };
  });
}

function expectRing(info: Focused, what: string): void {
  expect(info.outlineStyle, `${what} has an outline`).not.toBe("none");
  expect(info.outlineWidth, `${what} outline is at least 2px`).toBeGreaterThanOrEqual(2);
}

async function tabUntil(page: Page, matches: (info: Focused) => boolean, budget = 25): Promise<Focused> {
  for (let i = 0; i < budget; i += 1) {
    await page.keyboard.press("Tab");
    const info = await focused(page);
    if (matches(info)) return info;
  }
  throw new Error(`no focus stop matched within ${budget} Tab presses`);
}

for (const width of [375, 1280]) {
  test.describe(`[a11y] at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 }, deviceScaleFactor: 1 });

    test(`[a11y] skip link and header links show focus rings at ${width}px`, async ({ page }) => {
      await seedAndSignIn(page, `a11y${width}`);
      await page.goto("/");
      await page.keyboard.press("Tab");
      const skip = await focused(page);
      expect(skip.text).toBe("Skip to content");
      expectRing(skip, "skip link");
      for (const label of ["OCADE", "Connect computer", "Tasks", "Settings", "Account"]) {
        expectRing(await tabUntil(page, (f) => f.inHeader && f.text === label), `"${label}" link`);
      }
    });

    test(`[a11y] the sign-in form shows focus rings at ${width}px`, async ({ page }) => {
      await page.goto("/auth");
      expectRing(await tabUntil(page, (f) => f.text === "Email address"), "email input");
      expectRing(await tabUntil(page, (f) => f.text === "Email me a sign-in code"), "sign-in button");
    });
  });
}
