import { expect, test } from "@playwright/test";
import { seedAndSignIn } from "./helpers/ui";

// The real key never goes through fill(), traces, screenshots or video: all are off for this file, and
// the workflow scans every artifact for the key before upload.
test.use({ trace: "off", screenshot: "off", video: "off" });

const KEY = process.env.GEMINI_API_KEY ?? "";

test("[byok] save a real Gemini key through ocade-provider-keys, see its last four, then revoke it", async ({ page }) => {
  if (!KEY) console.log("[byok] SKIPPED: the GEMINI_API_KEY secret is absent in this run, so no real provider key can be validated.");
  test.skip(!KEY, "GEMINI_API_KEY secret absent");
  test.skip(process.env.E2E_FN_PROVIDER_KEYS !== "ok", "ocade-provider-keys did not boot");

  // The function admits only owners or accounts flagged production_verification.
  await seedAndSignIn(page, "byok", { appMetadata: { production_verification: true } });
  await page.goto("/settings");
  await page.getByLabel("Bring your own key").check();
  const field = page.getByLabel("Provider API key");
  await expect(field).toBeVisible();
  await field.evaluate((el, value) => {
    (el as HTMLInputElement).value = value;
  }, KEY);
  await page.getByRole("button", { name: "Save key" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Key saved" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("status").filter({ hasText: KEY.slice(-4) })).toBeVisible();

  await page.reload();
  await page.getByLabel("Bring your own key").check();
  await expect(page.getByText(`A key is saved, ending`)).toBeVisible();

  await page.getByRole("button", { name: "Remove key" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove key" }).click();
  await expect(page.getByRole("button", { name: "Remove key" })).toHaveCount(0);

  await page.reload();
  await page.getByLabel("Bring your own key").check();
  await expect(page.getByText("A key is saved")).toHaveCount(0);
});
