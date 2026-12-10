import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Smoke tests against the production build (vite build + vite preview), which is
 * the only place the strict CSP meta tag exists. Every request to the Supabase
 * origin is intercepted; a request to any other external origin fails the test.
 */

const MOCK_ORIGIN = "https://mock-project.supabase.test";
const STORAGE_KEY = "sb-mock-project-auth-token";
const SIGNED_IN_EMAIL = "member@example.test";
const CURRENT_SESSION_ID = "cccccccc-0000-4000-8000-000000000003";
const OTHER_SESSION_ID = "aaaaaaaa-0000-4000-8000-000000000001";

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function signedInSession(): object {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: `${base64url({ alg: "HS256", typ: "JWT" })}.${base64url({
      sub: "00000000-0000-4000-8000-000000000001",
      role: "authenticated",
      session_id: CURRENT_SESSION_ID,
      exp: expiresAt,
    })}.${Buffer.from("signature").toString("base64url")}`,
    refresh_token: "refresh-mock",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: expiresAt,
    user: {
      id: "00000000-0000-4000-8000-000000000001",
      aud: "authenticated",
      role: "authenticated",
      email: SIGNED_IN_EMAIL,
      app_metadata: {},
      user_metadata: {},
      created_at: "2026-01-01T00:00:00Z",
    },
  };
}

interface Observed {
  cspViolations: string[];
  pageErrors: string[];
  externalRequests: string[];
  mockedRequests: { url: string; method: string; body: unknown }[];
}

async function observe(page: Page): Promise<Observed> {
  const observed: Observed = { cspViolations: [], pageErrors: [], externalRequests: [], mockedRequests: [] };
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to (load|connect|execute|apply)/i.test(message.text())) {
      observed.cspViolations.push(message.text());
    }
  });
  page.on("pageerror", (error) => observed.pageErrors.push(error.message));
  page.on("request", (request) => {
    const url = new URL(request.url());
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    if (!local && url.origin !== MOCK_ORIGIN) observed.externalRequests.push(request.url());
  });
  await page.route(`${MOCK_ORIGIN}/**`, async (route) => {
    const request = route.request();
    let body: unknown = null;
    try {
      body = request.postDataJSON();
    } catch {
      body = request.postData();
    }
    observed.mockedRequests.push({ url: request.url(), method: request.method(), body });
    const url = request.url();
    if (url.includes("/auth/v1/user")) {
      // The second-factor check reads the user's factors from here; the fixture user has none.
      const user = (signedInSession() as { user: object }).user;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...user, factors: [] }),
      });
    }
    if (url.includes("/rest/v1/jarvis_devices")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          { id: "dev-1", name: "Studio Mac", platform: "macos", last_seen_at: null },
        ]),
      });
    }
    if (url.includes("/functions/v1/ocade-device-pair/start")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ code: "482915", expires_at: new Date(Date.now() + 600_000).toISOString() }),
      });
    }
    if (url.includes("/rest/v1/rpc/ocade_list_account_sessions")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            session_id: CURRENT_SESSION_ID,
            created_at: "2026-12-01T10:00:00Z",
            last_seen_at: "2026-12-09T09:00:00Z",
            expires_at: null,
            assurance: "aal1",
            user_agent: "Chromium on Linux",
            ip_address: null,
          },
          {
            session_id: OTHER_SESSION_ID,
            created_at: "2026-11-20T10:00:00Z",
            last_seen_at: "2026-12-08T09:00:00Z",
            expires_at: null,
            assurance: "aal1",
            user_agent: "Firefox on macOS",
            ip_address: null,
          },
        ]),
      });
    }
    if (url.includes("/rest/v1/rpc/ocade_revoke_account_session")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: "1" });
    }
    if (url.includes("/functions/v1/ocade-provider-keys")) {
      // Mirrors supabase/functions/ocade-provider-keys: every answer is KeyMetadata, and
      // `configured` is always present. Nothing is saved before the first POST.
      const metadata =
        request.method() === "POST" ? { configured: true, lastFour: "WXYZ" } : { configured: false };
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(metadata),
      });
    }
    if (url.includes("/functions/v1/ocade-account-delete")) {
      return route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({
          status: "deletion_scheduled",
          deletion_requested_at: "2026-12-09T10:00:00.000Z",
          purge_after: "2026-12-10T10:00:00.000Z",
        }),
      });
    }
    if (url.includes("/functions/v1/ocade-device-tasks")) {
      // ocade-device-tasks is implemented but not deployed (supabase/functions-pending), so the
      // gateway answers 404 for it. The site reads only the status and an `error` code from that.
      return route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ code: "NOT_FOUND", message: "Requested function was not found" }),
      });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  return observed;
}

async function expectEveryFieldLabelled(page: Page): Promise<void> {
  const unlabelled = await page
    .locator("input:not([type=hidden]), textarea, select")
    .evaluateAll((elements) =>
      elements
        .filter(
          (el) =>
            !(el as HTMLInputElement).labels?.length &&
            !el.getAttribute("aria-label") &&
            !el.getAttribute("aria-labelledby"),
        )
        .map((el) => el.outerHTML),
    );
  expect(unlabelled).toEqual([]);
}

function expectClean(observed: Observed): void {
  expect(observed.cspViolations).toEqual([]);
  expect(observed.pageErrors).toEqual([]);
  expect(observed.externalRequests).toEqual([]);
}

test.describe("signed out", () => {
  test("protected route redirects to sign-in", async ({ page }) => {
    const observed = await observe(page);
    await page.goto("/account-settings");
    await expect(page).toHaveURL(/\/auth$/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    expectClean(observed);
  });

  test("sign-in labels every field and sends a six-digit email code through the mocked Auth API", async ({ page }) => {
    const observed = await observe(page);
    await page.goto("/auth");
    await expectEveryFieldLabelled(page);

    await page.getByLabel("Email address").fill(SIGNED_IN_EMAIL);
    await page.getByRole("button", { name: "Email me a sign-in code" }).click();
    await expect(page).toHaveURL(/\/auth\/verify$/);
    await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();

    await expect.poll(() => observed.mockedRequests.some((request) => request.url.includes("/auth/v1/otp"))).toBe(true);

    const otp = observed.mockedRequests.find((request) => request.url.includes("/auth/v1/otp"));
    expect(otp?.method).toBe("POST");
    expect(otp?.body).toMatchObject({ email: SIGNED_IN_EMAIL });
    expectClean(observed);
  });

  test("the landing page has no CSP violations or external requests", async ({ page }) => {
    const observed = await observe(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expectClean(observed);
  });
});

test.describe("email code sign-in", () => {
  test("a six-digit code is requested, checked on blur, and verified through verifyOtp", async ({ page }) => {
    const observed = await observe(page);
    await page.goto("/auth");
    await page.getByLabel("Email address").fill(SIGNED_IN_EMAIL);
    await page.getByLabel("Email address").blur();
    await page.getByRole("button", { name: "Email me a sign-in code" }).click();
    await expect(page).toHaveURL(/\/auth\/verify$/);

    await page.getByLabel("Six-digit code").fill("12");
    await page.getByLabel("Six-digit code").blur();
    await expect(page.getByText("Enter all six digits from the email.")).toBeVisible();

    await page.getByLabel("Six-digit code").fill("123456");
    await expect(page.getByText("Enter all six digits from the email.")).toBeHidden();
    await page.getByRole("button", { name: "Verify code" }).click();

    await expect.poll(() => observed.mockedRequests.some((request) => request.url.includes("/auth/v1/verify"))).toBe(true);

    const verify = observed.mockedRequests.find((request) => request.url.includes("/auth/v1/verify"));
    expect(verify?.body).toMatchObject({ email: SIGNED_IN_EMAIL, token: "123456", type: "email" });
    expectClean(observed);
  });

  test("a rejected code explains what to do next and offers a new code", async ({ page }) => {
    const observed = await observe(page);
    await page.route(`${MOCK_ORIGIN}/auth/v1/verify**`, (route) =>
      route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ code: "otp_expired", msg: "Token has expired or is invalid" }),
      }),
    );
    await page.goto("/auth");
    await page.getByLabel("Email address").fill(SIGNED_IN_EMAIL);
    await page.getByRole("button", { name: "Email me a sign-in code" }).click();
    await page.getByLabel("Six-digit code").fill("654321");
    await page.getByRole("button", { name: "Verify code" }).click();

    await expect(page.getByRole("alert")).toContainText("Send a new code");
    await expect(page.getByRole("button", { name: /Send a new code/ })).toBeVisible();
    expectClean(observed);
  });

  test("a correct code opens the account page once the second-factor check passes", async ({ page }) => {
    const observed = await observe(page);
    await page.route(`${MOCK_ORIGIN}/auth/v1/verify**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(signedInSession()) }),
    );
    await page.goto("/auth");
    await page.getByLabel("Email address").fill(SIGNED_IN_EMAIL);
    await page.getByRole("button", { name: "Email me a sign-in code" }).click();
    await page.getByLabel("Six-digit code").fill("123456");
    await page.getByRole("button", { name: "Verify code" }).click();

    // The redirect only happens once the gate clears, so reaching the account page proves no TOTP step was owed.
    await expect(page).toHaveURL(/\/account-settings$/);
    await expect(page.getByText("Confirm it is you")).toHaveCount(0);
    expectClean(observed);
  });

  test("the Google callback without a session says what happened and how to retry", async ({ page }) => {
    const observed = await observe(page);
    await page.goto("/auth/callback?error=access_denied&error_description=denied");
    await expect(page.getByRole("heading", { name: "Sign-in did not finish" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/auth");
    expectClean(observed);
  });
});

test.describe("signed in", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(
      ([key, session]) => window.localStorage.setItem(key, JSON.stringify(session)),
      [STORAGE_KEY, signedInSession()] as const,
    );
  });

  test("account shows the signed-in address and the delete button stays locked until DELETE is typed", async ({
    page,
  }) => {
    const observed = await observe(page);
    await page.goto("/account-settings");
    await expect(page.getByText(SIGNED_IN_EMAIL)).toBeVisible();
    await expectEveryFieldLabelled(page);

    await page.getByRole("button", { name: "Delete account" }).click();
    const dialog = page.getByRole("dialog", { name: "Delete your account?" });
    await expect(dialog).toBeVisible();
    const deleteButton = dialog.getByRole("button", { name: "Delete my account" });
    await expect(deleteButton).toBeDisabled();
    await page.getByLabel("Type DELETE to confirm").fill("DELETE");
    await expect(deleteButton).toBeEnabled();

    await deleteButton.click();
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => observed.mockedRequests.some((request) => request.url.includes("/functions/v1/ocade-account-delete"))).toBe(true);
    const call = observed.mockedRequests.find((request) => request.url.includes("/functions/v1/ocade-account-delete"));
    expect(call?.body).toEqual({ confirmation: "DELETE" });
    expectClean(observed);
  });

  test("every route fits 375px and 1280px without horizontal overflow, and no button says OK or Submit", async ({
    page,
  }) => {
    const observed = await observe(page);
    const routes = ["/", "/account-settings", "/connect", "/settings", "/task"];
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      for (const route of routes) {
        await page.goto(route);
        await expect(page.locator("main#main")).toBeVisible();
        await expect(page.getByRole("button", { name: /^(ok|submit|proceed)$/i })).toHaveCount(0);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${route} at ${width}px`).toBeLessThanOrEqual(0);
      }
    }
    expectClean(observed);
  });

  test("account lists other sessions and ends one through the revoke RPC", async ({ page }) => {
    const observed = await observe(page);
    await page.goto("/account-settings");
    await expect(page.getByText("This device")).toBeVisible();
    await expect(page.getByRole("button", { name: "End session on Firefox on macOS" })).toBeVisible();
    await expect(page.getByRole("button", { name: "End session on Chromium on Linux" })).toHaveCount(0);

    await page.getByRole("button", { name: "End session on Firefox on macOS" }).click();
    await expect(page.getByRole("button", { name: "End session on Firefox on macOS" })).toBeVisible();

    await expect.poll(() => observed.mockedRequests.some((request) => request.url.includes("/rpc/ocade_revoke_account_session"))).toBe(true);

    const revoke = observed.mockedRequests.find((request) => request.url.includes("/rpc/ocade_revoke_account_session"));
    expect(revoke?.body).toEqual({ p_user_id: "00000000-0000-4000-8000-000000000001", p_session_id: OTHER_SESSION_ID });
    await expect.poll(() => observed.mockedRequests.some((request) => request.url.includes("/rpc/ocade_list_account_sessions"))).toBe(true);
    const list = observed.mockedRequests.find((request) => request.url.includes("/rpc/ocade_list_account_sessions"));
    expect(list?.body).toEqual({ p_user_id: "00000000-0000-4000-8000-000000000001" });
    expectClean(observed);
  });

  test("connect computer requests a code with the user's token and shows it", async ({ page }) => {
    const observed = await observe(page);
    await page.goto("/connect");
    await expect(page.getByRole("listitem").filter({ hasText: "Studio Mac" })).toBeVisible();

    await page.getByRole("button", { name: "Get a pairing code" }).click();
    await expect(page.getByText("482 915")).toBeVisible();

    await expect.poll(() => observed.mockedRequests.some((request) => request.url.includes("/functions/v1/ocade-device-pair/start"))).toBe(true);

    const start = observed.mockedRequests.find((request) => request.url.includes("/functions/v1/ocade-device-pair/start"));
    expect(start?.method).toBe("POST");
    expect(start?.body).toBeNull();

    // Only columns that exist on jarvis_devices are requested.
    await expect.poll(() => observed.mockedRequests.some((request) => request.url.includes("/rest/v1/jarvis_devices"))).toBe(true);
    const list = observed.mockedRequests.find((request) => request.url.includes("/rest/v1/jarvis_devices"));
    expect(decodeURIComponent(list?.url ?? "")).toContain("select=id,name,platform,last_seen_at");
    expectClean(observed);
  });

  test("settings uses managed models by default and shows only the last four of a saved BYOK key", async ({
    page,
  }) => {
    const observed = await observe(page);
    await page.goto("/settings");
    await expect(page.getByLabel("OCADE Managed (default)")).toBeChecked();

    await page.getByLabel("Bring your own key").check();
    await expectEveryFieldLabelled(page);
    const keyField = page.getByLabel("API key");
    await keyField.fill("sk-test-1234567890WXYZ");
    await page.getByRole("button", { name: "Save key" }).click();

    await expect(page.getByRole("status")).toContainText("ending ••••••••WXYZ");
    await expect(keyField).toHaveValue("");
    await expect(page.locator("body")).not.toContainText("sk-test-1234567890");

    // The page also loads key status with a GET on mount, so select the save call by method.
    const isSave = (request: { url: string; method: string }) =>
      request.url.includes("/functions/v1/ocade-provider-keys") && request.method === "POST";
    await expect.poll(() => observed.mockedRequests.some(isSave)).toBe(true);

    const call = observed.mockedRequests.find(isSave);
    expect(call?.body).toEqual({ key: "sk-test-1234567890WXYZ" });
    expectClean(observed);
  });

  test("task page reports a missing backend as an error and keeps the controls honest", async ({ page }) => {
    const observed = await observe(page);
    await page.goto("/task");
    await expectEveryFieldLabelled(page);
    await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Stop" })).toBeHidden();

    await page.getByLabel("Instruction").fill("Summarise my inbox");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("alert")).toContainText("could not complete that");
    expectClean(observed);
  });
});

test("the built bundle contains a CSP meta tag and no service-role material", () => {
  const dist = resolve(process.cwd(), "dist");
  const html = readFileSync(resolve(dist, "index.html"), "utf8");
  expect(html).toContain('http-equiv="Content-Security-Policy"');
  expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/i);

  const assets = readdirSync(resolve(dist, "assets")).filter((name) => /\.(js|css|html)$/.test(name));
  expect(assets.length).toBeGreaterThan(0);
  // supabase-js contains the bare prefix "sb_secret_" in its own prefix checks; a real key has a body after it.
  for (const name of assets) {
    expect(readFileSync(resolve(dist, "assets", name), "utf8")).not.toMatch(/sb_secret_[A-Za-z0-9_-]{8,}/);
  }
});
