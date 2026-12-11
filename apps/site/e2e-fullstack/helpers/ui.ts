import { expect, type Page } from "@playwright/test";
import { createUser, type SeededUser } from "./admin";
import { uniqueEmail } from "./env";
import { openMailbox } from "./mail";

/** Email-code sign-in through the real pages: /auth, mail from the local server, /auth/verify. */
export async function signInWithEmailCode(page: Page, email: string): Promise<void> {
  const mailbox = await openMailbox(email);
  await page.goto("/auth");
  await page.getByLabel("Email address").fill(email);
  await snap(page, "signin-email-filled");
  await page.getByRole("button", { name: "Email me a sign-in code" }).click();
  await expect(page).toHaveURL(/\/auth\/verify$/);
  await snap(page, "signin-code-page");
  const { code } = await mailbox.next();
  if (!code) throw new Error("the sign-in mail carried no E2E-CODE marker");
  await page.getByLabel("Six-digit code").fill(code);
  await page.getByRole("button", { name: "Verify code" }).click();
}

export async function expectSignedIn(page: Page): Promise<void> {
  await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Account" })).toBeVisible();
  await snap(page, "signed-in-home");
}

/** Seeds a fresh user (each suite and test owns its user) and signs it in through the UI. */
export async function seedAndSignIn(
  page: Page,
  tag: string,
  options: { appMetadata?: Record<string, unknown> } = {},
): Promise<SeededUser> {
  const user = await createUser(uniqueEmail(tag), options);
  await signInWithEmailCode(page, user.email);
  await expectSignedIn(page);
  return user;
}

export async function expectNoOverflow(page: Page, label: string): Promise<void> {
  const result = await page.evaluate(() => {
    const vw = window.innerWidth;
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const clipped = Array.from(document.querySelectorAll<HTMLElement>("a[href], button, input, textarea, select"))
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== "hidden";
      })
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.left < 0 || rect.right > vw;
      })
      .map((el) => `${el.tagName} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}"`);
    return { overflow, clipped };
  });
  expect(result.overflow, `${label} horizontal overflow`).toBeLessThanOrEqual(0);
  expect(result.clipped, `${label} clipped controls`).toEqual([]);
}

let shotCount = 0;
/** Full-page evidence screenshot kept even when the test passes (uploaded with the run artifacts). */
export async function snap(page: Page, name: string): Promise<void> {
  const dir = `${process.env.E2E_ARTIFACTS_DIR ?? "e2e-artifacts"}/shots`;
  shotCount += 1;
  await page.screenshot({ path: `${dir}/${String(shotCount).padStart(3, "0")}-${name}.png`, fullPage: true });
}
