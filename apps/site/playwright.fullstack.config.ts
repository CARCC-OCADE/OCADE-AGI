import { defineConfig, devices } from "@playwright/test";

/**
 * Full-stack site e2e: the production build served by `vite preview` on 127.0.0.1:4173 against a REAL
 * local Supabase stack (auth, Postgres, edge functions, mail). No route is mocked.
 * The stack and the preview server are started by .github/workflows/e2e-fullstack.yml; this config
 * starts nothing. Each spec title starts with its suite tag, [auth], [mfa] ... so --grep selects a suite.
 */
const OUT = process.env.E2E_ARTIFACTS_DIR ?? "e2e-artifacts";

export default defineConfig({
  testDir: "./e2e-fullstack",
  outputDir: `${OUT}/test-results`,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [
    ["list"],
    ["html", { outputFolder: `${OUT}/playwright-report`, open: "never" }],
    ["json", { outputFile: `${OUT}/playwright-results.json` }],
  ],
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(process.env.PW_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } } : {}),
      },
    },
  ],
});
