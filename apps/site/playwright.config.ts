import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
/** Fake Supabase origin. Every request to it is intercepted by the spec. */
export const MOCK_SUPABASE_URL = "https://mock-project.supabase.test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], ...(process.env.PW_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } } : {}) } }],
  webServer: {
    command: `./node_modules/.bin/vite build && ./node_modules/.bin/vite preview --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    env: {
      VITE_SUPABASE_URL: MOCK_SUPABASE_URL,
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_for_smoke_tests",
      // The browser routes accept only the site origin; the test build serves from loopback.
      VITE_SITE_ORIGIN: `http://127.0.0.1:${PORT}`,
    },
  },
});
