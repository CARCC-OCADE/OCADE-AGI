import { expect, test } from "@playwright/test";
import { seedAndSignIn, snap } from "./helpers/ui";

test("[settings] managed models are the default and the BYOK form validates the key shape", async ({ page }) => {
  await seedAndSignIn(page, "settings");
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByLabel("OCADE Managed (default)")).toBeChecked();
  await expect(page.getByText("OCADE Managed uses models included with your plan")).toBeVisible();
  await snap(page, "settings-default");

  await page.getByLabel("Bring your own key").check();
  // On the site origin the form shows, not the "only from ocade.in" notice.
  await expect(page.getByLabel("Provider API key")).toBeVisible();
  await page.getByLabel("Provider API key").fill("short");
  await page.getByLabel("Provider API key").blur();
  await expect(page.getByText("That is not a complete key")).toBeVisible();
  await snap(page, "settings-byok-invalid");

  await page.getByLabel("OCADE Managed (default)").check();
  await expect(page.getByText("OCADE Managed uses models included with your plan")).toBeVisible();
});
