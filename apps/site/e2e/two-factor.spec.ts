import { expect, test } from "@playwright/test";

/** TOTP enrol, verify and remove against the production build, with GoTrue's MFA routes mocked. */

const ORIGIN = "https://mock-project.supabase.test";
const USER_ID = "00000000-0000-4000-8000-000000000001";
const FACTOR_ID = "ffffffff-0000-4000-8000-000000000009";

function b64(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function session() {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER_ID, role: "authenticated", session_id: "cccccccc-0000-4000-8000-000000000003", aal: "aal2", exp })}.sig`,
    refresh_token: "r",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: exp,
    user: { id: USER_ID, aud: "authenticated", role: "authenticated", email: "member@example.test", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" },
  };
}

test("enrol, verify, then remove an authenticator", async ({ page }) => {
  let enrolled = false;
  const calls: string[] = [];
  await page.addInitScript((s) => localStorage.setItem("sb-mock-project-auth-token", JSON.stringify(s)), session());
  await page.route(`${ORIGIN}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const key = `${request.method()} ${url.pathname}`;
    calls.push(key);
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (key === "GET /auth/v1/user") {
      const factors = enrolled ? [{ id: FACTOR_ID, factor_type: "totp", status: "verified", friendly_name: "Phone" }] : [];
      return json({ ...session().user, factors });
    }
    if (key === "POST /auth/v1/factors") {
      return json({ id: FACTOR_ID, type: "totp", totp: { qr_code: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'/>", secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/x" } });
    }
    if (key === `POST /auth/v1/factors/${FACTOR_ID}/challenge`) return json({ id: "ch-1", type: "totp", expires_at: 9999999999 });
    if (key === `POST /auth/v1/factors/${FACTOR_ID}/verify`) {
      const body = request.postDataJSON() as { code: string };
      if (body.code !== "123456") return json({ code: "mfa_verification_failed", message: "bad" }, 400);
      enrolled = true;
      return json({ ...session() });
    }
    if (key === `DELETE /auth/v1/factors/${FACTOR_ID}`) {
      enrolled = false;
      return json({ id: FACTOR_ID });
    }
    return json({});
  });

  await page.goto("/security");
  await page.getByRole("button", { name: "Set up authenticator" }).click();
  await expect(page.getByText("JBSWY3DPEHPK3PXP")).toBeVisible();
  await expect(page.getByAltText("QR code for your authenticator app")).toBeVisible();

  await page.getByLabel("Authenticator code").fill("000000");
  await page.getByRole("button", { name: "Verify and turn on" }).click();
  await expect(page.getByRole("alert")).toContainText("did not work");

  await page.getByLabel("Authenticator code").fill("123456");
  await page.getByRole("button", { name: "Verify and turn on" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Two-step sign-in is on" })).toBeVisible();
  await expect(page.getByText("Phone")).toBeVisible();

  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Remove authenticator" }).click();
  await expect(page.getByRole("status").filter({ hasText: "is off" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Set up authenticator" })).toBeVisible();
  expect(calls).toContain(`DELETE /auth/v1/factors/${FACTOR_ID}`);
});
