import { test, expect } from '@playwright/test';

for (const width of [320, 390, 768]) {
  test.describe(`landing page at ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      // Skip the first-visit guide, which would cover the menu.
      // Key matches ONBOARDING_STORAGE_KEY in src/components/OnboardingModal.tsx.
      await page.addInitScript(() => {
        window.localStorage.setItem('soroban-empires:onboarding-dismissed', 'true');
      });
      await page.route('**/player/recent', (route) => route.fulfill({ json: { players: [] } }));
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    });

    test('does not scroll sideways', async ({ page }) => {
      const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);

      expect(pageWidth).toBeLessThanOrEqual(width);
    });

    test('opens the settings inside the screen', async ({ page }) => {
      await page.getByRole('button', { name: 'Settings' }).click();
      const panel = page.getByText('Preferences', { exact: true }).locator('..');
      await expect(panel).toBeVisible();

      const box = await panel.boundingBox();

      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    });
  });
}
