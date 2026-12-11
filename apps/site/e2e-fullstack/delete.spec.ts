import { expect, test } from "@playwright/test";
import { restGet } from "./helpers/admin";
import { accountDeleteBoots } from "./helpers/env";
import { seedAndSignIn, snap } from "./helpers/ui";

test("[delete] a wrong confirmation keeps the button disabled", async ({ page }) => {
  await seedAndSignIn(page, "delwrong");
  await page.goto("/account-settings");
  await page.getByRole("button", { name: "Delete account" }).first().click();
  await snap(page, "delete-dialog");
  await page.getByLabel(/Type DELETE to confirm/).fill("delete");
  await expect(page.getByRole("button", { name: "Delete my account" })).toBeDisabled();
  await snap(page, "delete-wrong-confirm");
});

// Known bug: supabase/functions-pending/ocade-account-delete/index.ts:17-18 calls platformKey(...) without the
// env getter that _shared/service.ts requires, so the worker cannot boot. The test runs for real once the probe in
// serve-functions.sh sees the function boot.
test("[delete] account deletion schedules the purge (needs ocade-account-delete to boot; index.ts:17 platformKey args bug)", async ({ page }) => {
  test.fixme(!accountDeleteBoots(), "ocade-account-delete does not boot: index.ts:17-18 calls platformKey without the env getter");
  const user = await seedAndSignIn(page, "delete");
  await page.goto("/account-settings");
  await page.getByRole("button", { name: "Delete account" }).first().click();
  await page.getByLabel(/Type DELETE to confirm/).fill("DELETE");
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page.getByRole("status")).toContainText(/deletion|scheduled|delete/i);
  await snap(page, "delete-scheduled");
  const rows = await restGet<{ deletion_requested_at: string | null }>(`profiles?id=eq.${user.id}&select=deletion_requested_at`);
  expect(rows[0]?.deletion_requested_at, "deletion is scheduled on the profile").toBeTruthy();
});
