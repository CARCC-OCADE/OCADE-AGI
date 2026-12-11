import { expect, test } from "@playwright/test";
import { freshCode } from "./helpers/totp";
import { openMailbox } from "./helpers/mail";
import { seedAndSignIn, snap } from "./helpers/ui";

test("[mfa] enrol TOTP on /security, sign out, and sign in again needing the authenticator code", async ({ page }) => {
  const user = await seedAndSignIn(page, "mfa");

  await page.goto("/security");
  await page.getByRole("button", { name: "Set up authenticator" }).click();
  await expect(page.getByAltText("QR code for your authenticator app")).toBeVisible();
  await snap(page, "mfa-enrol-qr");
  const secret = (await page.locator("code").first().innerText()).trim();
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);

  const enrolCode = await freshCode(secret);
  await page.getByLabel("Authenticator code").fill(enrolCode);
  await page.getByRole("button", { name: "Verify and turn on" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Two-step sign-in is on" })).toBeVisible();
  await snap(page, "mfa-enrolled");

  await page.goto("/account-settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Sign in" })).toBeVisible();

  // Second sign-in: the email code alone must not open the account.
  const mailbox = await openMailbox(user.email);
  // The local stack allows one email per address per second; wait it out.
  await page.waitForTimeout(1500);
  await page.goto("/auth");
  await page.getByLabel("Email address").fill(user.email);
  await page.getByRole("button", { name: "Email me a sign-in code" }).click();
  const { code } = await mailbox.next();
  await page.getByLabel("Six-digit code").fill(code ?? "");
  await page.getByRole("button", { name: "Verify code" }).click();
  await expect(page.getByRole("heading", { name: "Confirm it is you" })).toBeVisible();
  await snap(page, "mfa-challenge");

  // A wrong code is refused first.
  await page.getByLabel("Authenticator code").fill(enrolCode === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page.getByRole("alert")).toContainText("That code did not work");
  await snap(page, "mfa-wrong-code");

  // Then the right one, from a different 30 s step than the enrolment code.
  await page.getByLabel("Authenticator code").fill(await freshCode(secret, enrolCode));
  await page.getByRole("button", { name: "Verify and continue" }).click();
  // The nav shows "Account" at aal1 too, so wait for the challenge to clear first.
  await expect(page.getByRole("heading", { name: "Confirm it is you" })).toBeHidden();
  await page.goto("/security");
  await expect(page.getByRole("heading", { name: "Your authenticators" })).toBeVisible();
  await snap(page, "mfa-security-after");
});
