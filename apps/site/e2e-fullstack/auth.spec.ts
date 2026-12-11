import { expect, test } from "@playwright/test";
import { findUserByEmail, restGet } from "./helpers/admin";
import { createUser } from "./helpers/admin";
import { uniqueEmail } from "./helpers/env";
import { openMailbox } from "./helpers/mail";
import { expectSignedIn, signInWithEmailCode, snap } from "./helpers/ui";
import { totp } from "./helpers/totp";

test("[auth] TOTP helper matches the RFC 6238 vector", () => {
  // RFC 6238 appendix B: secret "12345678901234567890", T=59 s, SHA-1 -> 94287082 (8 digits), so 287082 in 6.
  expect(totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 59_000)).toBe("287082");
});

test("[auth] a new person signs up with an emailed code, then signs out and signs in again", async ({ page }) => {
  const email = uniqueEmail("signup");
  await signInWithEmailCode(page, email);
  await expectSignedIn(page);

  const created = await findUserByEmail(email);
  expect(created, "sign-up created the auth user").not.toBeNull();
  const profiles = await restGet<{ id: string }>(`profiles?id=eq.${created!.id}&select=id`);
  expect(profiles.length, "the profiles row exists").toBe(1);

  await page.goto("/account-settings");
  await expect(page.getByText(email)).toBeVisible();
  await snap(page, "account-settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Sign in" })).toBeVisible();

  // The stack's per-address mail limit is one second (patch-config.py). The second request would otherwise
  // land inside it and be refused with a 429, which the page reports as "We could not send a code".
  await page.waitForTimeout(1500);
  await signInWithEmailCode(page, email);
  await expectSignedIn(page);
});

test("[auth] a wrong code is refused with recovery text and no session", async ({ page }) => {
  const user = await createUser(uniqueEmail("badcode"));
  const mailbox = await openMailbox(user.email);
  await page.goto("/auth");
  await page.getByLabel("Email address").fill(user.email);
  await page.getByRole("button", { name: "Email me a sign-in code" }).click();
  await expect(page).toHaveURL(/\/auth\/verify$/);
  const { code } = await mailbox.next();
  const wrong = code === "000000" ? "111111" : "000000";
  await page.getByLabel("Six-digit code").fill(wrong);
  await page.getByRole("button", { name: "Verify code" }).click();
  await expect(page.getByRole("alert")).toContainText("That code did not work");
  await snap(page, "wrong-code-error");
  await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Sign in" })).toBeVisible();
});

test("[auth] a protected page sends a signed-out visitor to sign-in", async ({ page }) => {
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/auth$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
