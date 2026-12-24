import { defineConfig } from '@playwright/test'
// Playwright's WebKit loses the body of a request once a service worker is active, so the stand-in server would see empty
// messages. Safari itself does not; the worker is tested in Chrome (app/pwa.spec.js).
const quirks = { webkit: { serviceWorkers: 'block' } }
const ORIGIN = `http://127.0.0.1:${process.env.PORT || 4173}` // several people can test on one computer, each on a port
export default defineConfig({
  testDir: '.',
  testMatch: ['story/*.spec.js', 'app/*.spec.js'],
  timeout: 120000,
  // GitHub stops the job after 75 minutes; ending first keeps the list of what failed.
  globalTimeout: process.env.CI ? 60 * 60000 : 0,
  workers: 1,
  webServer: process.env.PRODUCTION
    ? undefined
    : { command: 'node story/serve.mjs', url: ORIGIN },
  use: {
    baseURL: process.env.PRODUCTION ? 'https://ocade.in' : ORIGIN,
    screenshot: 'only-on-failure',
    launchOptions: {
      // A machine that brings its own Chromium names it here instead of downloading Playwright's.
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      // Playwright cannot grant Firefox the microphone, so it starts allowed, with a made-up sound. No gliding: the mouse
      // would land where the page was a moment ago.
      firefoxUserPrefs: { 'permissions.default.microphone': 1, 'media.navigator.streams.fake': true, 'general.smoothScroll': false, 'webgl.force-enabled': true,
        'browser.download.viewableInternally.enabledTypes': '' } // else Firefox also opens a saved WebP in a tab
    }
  },
  projects: ['chromium', 'webkit', 'firefox'].flatMap(browserName => [
    { name: browserName + '-desktop', use: { browserName, ...quirks[browserName], viewport: { width: 1440, height: 900 } } },
    { name: browserName + '-mobile', use: { browserName, ...quirks[browserName], viewport: { width: 390, height: 844 }, hasTouch: true } }
  ])
})
