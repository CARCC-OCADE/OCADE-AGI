import { expect, test, type Page } from "@playwright/test";

/**
 * Layout and keyboard checks at 375px and 1280px, at deviceScaleFactor 1. Every request to the
 * mock Supabase origin is answered here; this file keeps its own mock so it does not depend on
 * smoke.spec.ts. Session and device names are long on purpose, so wrapping is exercised.
 */

const MOCK_ORIGIN = "https://mock-project.supabase.test";
const STORAGE_KEY = "sb-mock-project-auth-token";
const USER_ID = "00000000-0000-4000-8000-000000000001";
const LONG_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15 Extended-Build-Identifier-For-Testing";

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function signedInSession(): object {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: `${base64url({ alg: "HS256", typ: "JWT" })}.${base64url({
      sub: USER_ID,
      role: "authenticated",
      session_id: "cccccccc-0000-4000-8000-000000000003",
      exp: expiresAt,
    })}.${Buffer.from("signature").toString("base64url")}`,
    refresh_token: "refresh-mock",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: expiresAt,
    user: {
      id: USER_ID,
      aud: "authenticated",
      role: "authenticated",
      email: "member.with.a.long.address@example.test",
      app_metadata: {},
      user_metadata: {},
      created_at: "2026-01-01T00:00:00Z",
    },
  };
}

async function mockBackend(page: Page): Promise<void> {
  await page.route(`${MOCK_ORIGIN}/**`, (route) => {
    const url = route.request().url();
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    // The second-factor gate reads the user's factors here; the fixture user has none.
    if (url.includes("/auth/v1/user")) return json({ ...(signedInSession() as { user: object }).user, factors: [] });
    if (url.includes("/rest/v1/jarvis_devices")) {
      return json([{ id: "dev-1", name: "Studio Mac mini in the back room of the office on the third floor", platform: "macos", last_seen_at: null }]);
    }
    if (url.includes("/rpc/ocade_list_account_sessions")) {
      return json([
        {
          session_id: "cccccccc-0000-4000-8000-000000000003",
          created_at: "2026-12-01T10:00:00Z",
          last_seen_at: "2026-12-09T09:00:00Z",
          expires_at: null,
          assurance: "aal1",
          user_agent: LONG_AGENT,
          ip_address: null,
        },
        {
          session_id: "aaaaaaaa-0000-4000-8000-000000000001",
          created_at: "2026-11-20T10:00:00Z",
          last_seen_at: "2026-12-08T09:00:00Z",
          expires_at: null,
          assurance: "aal1",
          user_agent: LONG_AGENT,
          ip_address: null,
        },
      ]);
    }
    if (url.includes("/functions/v1/ocade-provider-keys")) return json({ configured: false });
    // ocade-device-tasks is not deployed yet, so the gateway answers 404.
    if (url.includes("/functions/v1/ocade-device-tasks")) {
      return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ code: "NOT_FOUND" }) });
    }
    return json({});
  });
}

async function openPage(page: Page, path: string, signedIn: boolean): Promise<void> {
  if (signedIn) {
    await page.addInitScript(
      ([key, session]) => window.localStorage.setItem(key, JSON.stringify(session)),
      [STORAGE_KEY, signedInSession()] as const,
    );
  }
  await mockBackend(page);
  await page.goto(path);
  await expect(page.locator("main#main")).toBeVisible();
}

interface Focused {
  text: string;
  inMain: boolean;
  inHeader: boolean;
  outlineStyle: string;
  outlineWidth: number;
  left: number;
  right: number;
  top: number;
}

async function focused(page: Page): Promise<Focused> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const fromLabel = el instanceof HTMLInputElement ? el.labels?.[0]?.textContent : undefined;
    const label = el.getAttribute("aria-label") ?? fromLabel ?? el.textContent ?? "";
    return {
      text: label.trim(),
      inMain: el.closest("main#main") !== null,
      inHeader: el.closest("header") !== null,
      outlineStyle: style.outlineStyle,
      outlineWidth: Number.parseFloat(style.outlineWidth),
      left: rect.left,
      right: rect.right,
      top: rect.top,
    };
  });
}

function expectRing(info: Focused, what: string): void {
  expect(info.outlineStyle, `${what} has an outline`).not.toBe("none");
  expect(info.outlineWidth, `${what} outline is at least 2px`).toBeGreaterThanOrEqual(2);
}

/** Presses Tab until the focused element matches, up to a fixed budget. Real key presses, not .focus(). */
async function tabUntil(page: Page, matches: (info: Focused) => boolean, budget = 25): Promise<Focused> {
  for (let i = 0; i < budget; i += 1) {
    await page.keyboard.press("Tab");
    const info = await focused(page);
    if (matches(info)) return info;
  }
  throw new Error(`no focus stop matched within ${budget} Tab presses`);
}

async function clippedControls(page: Page): Promise<{ overflow: number; clipped: string[] }> {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const clipped = Array.from(document.querySelectorAll<HTMLElement>("a[href], button, input, textarea, select"))
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden";
      })
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.left < 0 || rect.right > vw;
      })
      .map((el) => {
        const rect = el.getBoundingClientRect();
        const name = (el.getAttribute("aria-label") ?? el.textContent ?? el.tagName).trim().slice(0, 40);
        return `${el.tagName} "${name}" ${Math.round(rect.left)}..${Math.round(rect.right)}`;
      });
    return { overflow, clipped };
  });
}

const SIGNED_OUT_ROUTES = ["/", "/auth", "/sign-in", "/auth/verify", "/auth/callback?error=access_denied", "/no-such-page"];
const SIGNED_IN_ROUTES = ["/", "/account-settings", "/connect", "/settings", "/task"];

for (const width of [375, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 }, deviceScaleFactor: 1 });

    test("signed-out routes do not overflow and no control is clipped", async ({ page }) => {
      for (const route of SIGNED_OUT_ROUTES) {
        await openPage(page, route, false);
        const result = await clippedControls(page);
        expect(result.overflow, `${route} horizontal overflow`).toBeLessThanOrEqual(0);
        expect(result.clipped, `${route} clipped controls`).toEqual([]);
      }
    });

    test("signed-in routes do not overflow and no control is clipped", async ({ page }) => {
      for (const route of SIGNED_IN_ROUTES) {
        await openPage(page, route, true);
        const result = await clippedControls(page);
        expect(result.overflow, `${route} horizontal overflow`).toBeLessThanOrEqual(0);
        expect(result.clipped, `${route} clipped controls`).toEqual([]);
      }
    });

    test("the skip link is the first Tab stop, sits inside the viewport and moves focus into main", async ({ page }) => {
      await openPage(page, "/", true);
      await page.keyboard.press("Tab");
      const skip = await focused(page);
      expect(skip.text).toBe("Skip to content");
      expect(skip.top, "skip link is on screen once focused").toBeGreaterThanOrEqual(0);
      expect(skip.left).toBeGreaterThanOrEqual(0);
      expect(skip.right).toBeLessThanOrEqual(width);
      expectRing(skip, "skip link");

      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/#main$/);
      await page.keyboard.press("Tab");
      const next = await focused(page);
      expect(next.inMain, "the next Tab stop is inside main").toBe(true);
    });

    test("every header link, including the brand, shows a focus ring when reached by keyboard", async ({ page }) => {
      await openPage(page, "/", true);
      const labels = ["OCADE", "Connect computer", "Tasks", "Settings", "Account"];
      for (const label of labels) {
        const info = await tabUntil(page, (f) => f.inHeader && f.text === label);
        expectRing(info, `"${label}" link`);
        expect(info.left).toBeGreaterThanOrEqual(0);
        expect(info.right).toBeLessThanOrEqual(width);
      }
    });

    test("the sign-in form shows a focus ring on its input and its button", async ({ page }) => {
      await openPage(page, "/auth", false);
      const field = await tabUntil(page, (f) => f.text === "Email address");
      expectRing(field, "email input");
      const button = await tabUntil(page, (f) => f.text === "Email me a sign-in code");
      expectRing(button, "sign-in button");
    });

    test("the error notices that appear after an action fit the viewport", async ({ page }) => {
      await openPage(page, "/settings", true);
      await page.getByLabel("Bring your own key").check();
      await page.route(`${MOCK_ORIGIN}/functions/v1/ocade-provider-keys`, (route) =>
        route.request().method() === "POST"
          ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" })
          : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ configured: false }) }),
      );
      await page.getByLabel("Provider API key").fill("sk-test-1234567890WXYZ");
      await page.getByRole("button", { name: "Save key" }).click();
      await expect(page.getByRole("alert").filter({ hasText: "We could not save your key" })).toBeVisible();
      const settingsState = await clippedControls(page);
      expect(settingsState.overflow, "settings error state overflow").toBeLessThanOrEqual(0);
      expect(settingsState.clipped, "settings error state clipped controls").toEqual([]);

      await openPage(page, "/task", true);
      await page.getByLabel("Instruction").fill("Summarise my inbox");
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByRole("alert")).toContainText("could not complete that");
      const taskState = await clippedControls(page);
      expect(taskState.overflow, "task alert state overflow").toBeLessThanOrEqual(0);
      expect(taskState.clipped, "task alert state clipped controls").toEqual([]);
    });

    test("settings radios and the key input show a focus ring", async ({ page }) => {
      await openPage(page, "/settings", true);
      const radio = await tabUntil(page, (f) => f.text === "OCADE Managed (default)");
      expectRing(radio, "managed radio");
      await page.getByLabel("Bring your own key").check();
      const key = await tabUntil(page, (f) => f.text === "Provider API key");
      expectRing(key, "provider key input");
    });
  });
}
