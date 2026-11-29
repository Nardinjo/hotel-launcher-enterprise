import { expect, test } from '@playwright/test';
import { signIn } from './support';

test('on a phone, the navigation opens from the menu button and every page fits the screen', async ({ page }) => {
  await signIn(page, '/dashboard');
  for (const label of ['Hotels', 'TV fleet', 'Guest messages', 'System status']) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('navigation', { name: 'Main' }).getByText(label, { exact: true }).click();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${label} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});
