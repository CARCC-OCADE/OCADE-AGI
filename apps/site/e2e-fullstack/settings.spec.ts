import { expect, test } from "@playwright/test";
import { seedAndSignIn, snap } from "./helpers/ui";

test("[settings] managed models are the default and the BYOK form validates the key shape", async ({ page }) => {
  await seedAndSignIn(page, "settings");
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByLabel("OCADE Managed (default)")).toBeChecked();
  await expect(page.getByText("OCADE Managed uses models included with your plan")).toBeVisible();
  await snap(page, "settings-default");

  await page.getByLabel("Bring your own key").check();
  // On the site origin the form shows, not the "only from ocade.in" notice.
  await expect(page.getByLabel("Provider API key")).toBeVisible();
  await page.getByLabel("Provider API key").fill("short");
  await page.getByLabel("Provider API key").blur();
  await expect(page.getByText("That is not a complete key")).toBeVisible();
  await snap(page, "settings-byok-invalid");

  await page.getByLabel("OCADE Managed (default)").check();
  await expect(page.getByText("OCADE Managed uses models included with your plan")).toBeVisible();
});

test("[settings] BYOK status on a fresh ordinary account (diagnostic)", async ({ page }) => {
  const seen: string[] = [];
  page.on("response", async (res) => {
    if (!res.url().includes("/functions/v1/ocade-provider-keys")) return;
    const body = await res.text().catch(() => "");
    const code = /"error"\s*:\s*"([A-Za-z_]{1,40})"/.exec(body)?.[1] ?? "-";
    seen.push(`${res.request().method()} ${res.status()} error=${code} acao=${res.headers()["access-control-allow-origin"] ?? "-"}`);
  });
  page.on("requestfailed", (req) => {
    if (req.url().includes("/functions/v1/ocade-provider-keys")) seen.push(`FAILED ${req.method()} ${req.failure()?.errorText}`);
  });
  await seedAndSignIn(page, "settings-byok-status");
  await page.goto("/settings");
  await page.getByLabel("Bring your own key").check();
  await page.waitForTimeout(3000);
  console.log(`[byok-status-diag] origin=${new URL(page.url()).origin} responses=${JSON.stringify(seen)}`);
  console.log(`[byok-status-diag] alert=${JSON.stringify(await page.getByRole("alert").allTextContents())}`);
  await snap(page, "settings-byok-fresh-account");
});
