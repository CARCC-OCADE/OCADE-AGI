import { expect, test } from "@playwright/test";

/**
 * Password reset against the production build. Every request to the Supabase origin is
 * answered by the spec; nothing reaches a real project.
 */

const MOCK_ORIGIN = "https://mock-project.supabase.test";
const EMAIL = "member@example.test";

test("requesting a reset link posts the address and asks for a return to the update page", async ({ page }) => {
  const recoverRequests: { url: URL; body: unknown }[] = [];
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    if (!local && url.origin !== MOCK_ORIGIN) externalRequests.push(request.url());
  });
  await page.route(`${MOCK_ORIGIN}/**`, async (route) => {
    if (route.request().url().includes("/auth/v1/recover")) {
      recoverRequests.push({ url: new URL(route.request().url()), body: route.request().postDataJSON() });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });

  await page.goto("/reset-password");
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await page.getByLabel("Email address").fill(EMAIL);
  await page.getByRole("button", { name: "Send reset link" }).click();

  await expect(page.getByRole("status")).toContainText(`If an account exists for ${EMAIL}, we sent a link`);
  await expect.poll(() => recoverRequests.length).toBe(1);

  const [recover] = recoverRequests;
  expect(recover.body).toMatchObject({ email: EMAIL });
  // The link must come back to the update page on this origin; supabase-js may add a flow id after the path.
  expect(recover.url.searchParams.get("redirect_to")).toMatch(
    /^http:\/\/127\.0\.0\.1:4173\/reset-password\/update(\?|$)/,
  );
  expect(externalRequests).toEqual([]);
});

test("an expired reset link says so and offers a new request without calling the Auth API", async ({ page }) => {
  let authCalls = 0;
  await page.route(`${MOCK_ORIGIN}/**`, (route) => {
    authCalls += 1;
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });

  await page.goto("/reset-password/update#error=access_denied&error_code=otp_expired&error_description=expired");
  await expect(page.getByRole("heading", { name: "This reset link is no longer valid" })).toBeVisible();
  await page.getByRole("link", { name: "Request a new link" }).click();
  await expect(page).toHaveURL(/\/reset-password$/);
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  expect(authCalls).toBe(0);
});
