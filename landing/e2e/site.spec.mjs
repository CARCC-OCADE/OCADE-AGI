import { test, expect } from '@playwright/test';

const BASE = process.env.SITE_URL || 'https://ocade.in';
const HOME = `${BASE}/home`;
const WIDTHS = [320, 375, 390, 430, 768, 1024, 1366, 1440, 1920];

for (const width of WIDTHS) {
  test.describe(`viewport ${width}`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('home loads clean, no overflow, nav resolves', async ({ page }) => {
      const errors = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      page.on('pageerror', (e) => errors.push(String(e)));

      const res = await page.goto(HOME, { waitUntil: 'networkidle' });
      expect(res.status()).toBe(200);
      expect(errors).toEqual([]);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);

      const hrefs = await page.$$eval('#nav a', (as) => as.map((a) => a.getAttribute('href')));
      expect(hrefs.length).toBeGreaterThan(0);
      for (const h of hrefs) {
        if (h.startsWith('#')) {
          expect(await page.locator(h).count(), `anchor ${h}`).toBeGreaterThan(0);
        } else {
          const r = await page.request.get(new URL(h, HOME).href);
          expect(r.status(), h).toBeLessThan(400);
        }
      }
    });

    test('mobile menu', async ({ page }) => {
      await page.goto(HOME);
      const btn = page.locator('#menu');
      if (!(await btn.isVisible())) {
        await expect(page.locator('#nav')).toBeVisible();
        return;
      }
      await expect(page.locator('#nav')).toBeHidden();
      await btn.click();
      await expect(btn).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('#nav')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('#nav')).toBeHidden();
    });

    test('investor form rejects invalid email', async ({ page }) => {
      let posted = false;
      page.on('request', (r) => r.url().includes('/api/investor-interest') && (posted = true));
      await page.goto(HOME);
      await page.fill('#inv-email', 'not-an-email');
      await page.locator('#invest button[type=submit]').click();
      await expect(page.locator('#inv-msg')).toContainText(/valid email/i);
      expect(posted).toBe(false);
    });
  });
}

test('/investor-leads is noindex', async ({ request }) => {
  const r = await request.get(`${BASE}/investor-leads`, { maxRedirects: 0 });
  const header = r.headers()['x-robots-tag'] || '';
  const body = await r.text();
  expect(header + body).toMatch(/noindex/i);
});

test('security.txt 200', async ({ request }) => {
  const r = await request.get(`${BASE}/.well-known/security.txt`);
  expect(r.status()).toBe(200);
});
