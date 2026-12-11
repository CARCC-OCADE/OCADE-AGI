import { expect, test } from "@playwright/test";
import { seedAndSignIn, snap } from "./helpers/ui";

test("[settings] the signed-in sessions list loads for a fresh account and marks this device", async ({ page }) => {
  const rpcStatuses: number[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/rpc/ocade_list_account_sessions")) rpcStatuses.push(response.status());
  });

  await seedAndSignIn(page, "sessions");
  await page.goto("/account-settings");
  await expect(page.getByRole("heading", { name: "Signed-in sessions" })).toBeVisible();
  await expect(page.getByText("This device", { exact: true })).toBeVisible();
  await expect(page.getByText("Only this device is signed in.")).toBeVisible();
  await expect(page.getByText("Other signed-in sessions are not shown right now.")).toHaveCount(0);
  await expect(page.getByText("We could not load your sessions.")).toHaveCount(0);
  expect(rpcStatuses.length).toBeGreaterThan(0);
  expect(rpcStatuses.every((status) => status === 200)).toBe(true);
  await snap(page, "account-sessions-loaded");
});
