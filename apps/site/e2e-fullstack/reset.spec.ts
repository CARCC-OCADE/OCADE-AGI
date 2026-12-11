import { expect, test } from "@playwright/test";
import { createUser, passwordGrantStatus } from "./helpers/admin";
import { uniqueEmail } from "./helpers/env";
import { openMailbox } from "./helpers/mail";
import { snap } from "./helpers/ui";

test("[reset] password reset by emailed link changes the password", async ({ page }) => {
  const oldPassword = "old-Password-123";
  const newPassword = "new-Password-4567";
  const user = await createUser(uniqueEmail("reset"), { password: oldPassword });
  expect(await passwordGrantStatus(user.email, oldPassword)).toBe(200);

  const mailbox = await openMailbox(user.email);
  await page.goto("/reset-password");
  await page.getByLabel("Email address").fill(user.email);
  await snap(page, "reset-request");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await snap(page, "reset-check-email");

  const { link } = await mailbox.next();
  expect(link, "the recovery mail carries a link").toBeTruthy();
  // PKCE: the link must be opened in the browser that asked for it (same storage).
  await page.goto(link!);
  await expect(page).toHaveURL(/\/reset-password\/update/);
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await snap(page, "reset-choose-password");

  await page.getByLabel("New password", { exact: true }).fill(newPassword);
  await page.getByLabel("Confirm new password").fill(newPassword);
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible();
  await snap(page, "reset-updated");

  expect(await passwordGrantStatus(user.email, newPassword), "new password works").toBe(200);
  expect(await passwordGrantStatus(user.email, oldPassword), "old password is refused").toBe(400);
});

test("[reset] the update page without a recovery session shows the expired-link state", async ({ page }) => {
  await page.goto("/reset-password/update");
  // Without a recovery session the update page shows the expired-link state.
  await expect(page.getByRole("heading", { name: "This reset link is no longer valid" })).toBeVisible();
  await snap(page, "reset-expired");
});
