import { defineConfig } from '@playwright/test'

// Fixture run: the real built portal Worker and client, with every network request answered by
// the test. It proves portal behaviour only; it is not a staging or production session.
export default defineConfig({
  testDir: './e2e',
  testMatch: /account-portal\.fixture\.spec\.ts/,
  timeout: 30_000,
  retries: 0,
  reporter: [['list']],
  outputDir: './e2e/test-results',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: process.env.PW_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PW_CHROMIUM_EXECUTABLE } : {}
  }
})
