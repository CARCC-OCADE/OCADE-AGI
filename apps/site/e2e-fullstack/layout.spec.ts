import { expect, test } from "@playwright/test";
import { expectNoOverflow, seedAndSignIn, snap } from "./helpers/ui";

const SIGNED_OUT = ["/", "/auth", "/auth/verify", "/reset-password", "/privacy", "/terms", "/no-such-page"];
const SIGNED_IN = ["/", "/account-settings", "/security", "/connect", "/settings", "/task"];

for (const width of [375, 1280]) {
  test.describe(`[layout] at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 }, deviceScaleFactor: 1 });

    test(`[layout] signed-out routes do not overflow at ${width}px`, async ({ page }) => {
      for (const route of SIGNED_OUT) {
        await page.goto(route);
        await expect(page.locator("main#main")).toBeVisible();
        await expectNoOverflow(page, route);
        await snap(page, `out-${width}-${route.replace(/\//g, "_")}`);
      }
    });

    test(`[layout] signed-in routes do not overflow at ${width}px`, async ({ page }) => {
      await seedAndSignIn(page, `layout${width}`);
      for (const route of SIGNED_IN) {
        await page.goto(route);
        await expect(page.locator("main#main")).toBeVisible();
        await expectNoOverflow(page, route);
        await snap(page, `in-${width}-${route.replace(/\//g, "_")}`);
      }
    });
  });
}
