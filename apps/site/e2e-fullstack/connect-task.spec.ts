import { expect, test } from "@playwright/test";
import { restGet } from "./helpers/admin";
import { completePairing, deviceTasks } from "./helpers/device";
import { seedAndSignIn, snap } from "./helpers/ui";

test("[connect-task] pair a computer as the companion does, start a task, claim it, then STOP it", async ({ page }) => {
  const user = await seedAndSignIn(page, "task");

  // Connect: the site shows a code; the test completes pairing like apps/companion does.
  await page.goto("/connect");
  await expect(page.getByText("No computers yet")).toBeVisible();
  await snap(page, "connect-empty");
  await page.getByRole("button", { name: "Get a pairing code" }).click();
  const shown = (await page.locator("p.code").innerText()).replace(/\s/g, "");
  expect(shown).toMatch(/^\d{6}$/);
  await snap(page, "connect-code");

  const paired = await completePairing(shown, "e2e-linux-box");
  expect(paired.status).toBe(200);
  expect(paired.token, "device token issued").toBeTruthy();
  expect((await completePairing(shown, "e2e-linux-box")).status, "a code works once").toBe(401);

  await page.getByRole("button", { name: "Refresh list" }).click();
  await expect(page.getByText("e2e-linux-box")).toBeVisible();
  await snap(page, "connect-paired");

  // Start a task from /task.
  await page.goto("/task");
  await expect(page.getByLabel("Computer")).toContainText("e2e-linux-box");
  await snap(page, "task-form");
  await page.getByLabel("Instruction").fill("e2e: say hello");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Status:" })).toContainText("Queued");
  await snap(page, "task-queued");

  // The device sees the queued task, claims it and reports running (the companion's side).
  const queued = await deviceTasks(paired.token!, "/tasks");
  const tasks = (queued.body as { tasks: { id: string; prompt: string }[] }).tasks;
  expect(tasks.map((t) => t.prompt)).toContain("e2e: say hello");
  const taskId = tasks.find((t) => t.prompt === "e2e: say hello")!.id;
  expect((await deviceTasks(paired.token!, `/tasks/${taskId}/claim`, { method: "POST" })).status).toBe(200);
  expect((await deviceTasks(paired.token!, `/tasks/${taskId}`, { method: "PATCH", body: { status: "running" } })).status).toBe(200);

  // STOP from the page.
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Status:" })).toContainText("Stopped");
  await snap(page, "task-stopped");
  const rows = await restGet<{ status: string; user_id: string }>(`ocade_device_tasks?id=eq.${taskId}&select=status,user_id`);
  expect(rows[0]?.status).toBe("stopped");
  expect(rows[0]?.user_id).toBe(user.id);
  // Stopped is sticky: the device can no longer move it.
  expect((await deviceTasks(paired.token!, `/tasks/${taskId}`, { method: "PATCH", body: { status: "completed" } })).status).toBe(409);
});

// ponytail: no task history page exists in apps/site/src/App.tsx (routes: /task, /connect, /settings, ...);
// the device-side list is covered above.
