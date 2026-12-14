// Cloud-runner tests against the live https://ocade.in (no local server): offline mode and device menus.
import { defineConfig, devices } from '@playwright/test'
export default defineConfig({
  testDir: '.',
  timeout: 30 * 60 * 1000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'https://ocade.in', actionTimeout: 60000, navigationTimeout: 60000, screenshot: 'only-on-failure', trace: 'off' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], browserName: 'chromium' } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], browserName: 'webkit' } }
  ]
})
