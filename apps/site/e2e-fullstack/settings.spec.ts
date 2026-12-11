import { expect, test } from "@playwright/test";
import { seedAndSignIn, snap } from "./helpers/ui";

test("[settings] managed models are the default and the BYOK form validates the key shape", async ({ page }) => {
  // BYOK is offered only to admitted accounts (owner or production_verification), so flag this one.
  await seedAndSignIn(page, "settings", { appMetadata: { production_verification: true } });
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

test("[settings] BYOK on a fresh ordinary account never offers a Save that cannot work", async ({ page }) => {
  const seen: string[] = [];
  page.on("response", (res) => {
    if (res.url().includes("/functions/v1/ocade-provider-keys")) seen.push(`${res.request().method()} ${res.status()}`);
  });
  await seedAndSignIn(page, "settings-byok-status");
  await page.goto("/settings");
  await page.getByLabel("Bring your own key").check();
  await expect.poll(() => seen.length, { timeout: 15_000 }).toBeGreaterThan(0);
  console.log(`[byok-status] ordinary account responses=${JSON.stringify(seen)}`);
  await expect(page.getByText(/not enabled for your account yet|could not check for a saved key/)).toBeVisible();
  await snap(page, "settings-byok-fresh-account");
  // Either the honest "not enabled" state (no form) or the unavailable state with Save off.
  const save = page.getByRole("button", { name: "Save key" });
  if (await save.count()) {
    await expect(save).toBeDisabled();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  }
});
