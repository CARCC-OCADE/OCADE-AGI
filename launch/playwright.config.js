import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: '.',
  testMatch: ['story/*.spec.js', 'app/*.spec.js'],
  timeout: 120000,
  // GitHub stops the job after 75 minutes; ending first keeps the list of what failed.
  globalTimeout: process.env.CI ? 60 * 60000 : 0,
  workers: 1,
  webServer: process.env.PRODUCTION
    ? undefined
    : { command: 'node story/serve.mjs', url: 'http://127.0.0.1:4173' },
  use: {
    baseURL: process.env.PRODUCTION ? 'https://ocade.in' : 'http://127.0.0.1:4173',
    screenshot: 'only-on-failure',
    launchOptions: {
      // A machine that brings its own Chromium names it here instead of downloading Playwright's.
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      // Playwright cannot grant Firefox the microphone, so it starts allowed, with a made-up sound. No gliding: the mouse
      // would land where the page was a moment ago.
      firefoxUserPrefs: { 'permissions.default.microphone': 1, 'media.navigator.streams.fake': true, 'general.smoothScroll': false }
    }
  },
  projects: ['chromium', 'webkit', 'firefox'].flatMap(browserName => [
    { name: browserName + '-desktop', use: { browserName, viewport: { width: 1440, height: 900 } } },
    { name: browserName + '-mobile', use: { browserName, viewport: { width: 390, height: 844 }, hasTouch: true } }
  ])
})
