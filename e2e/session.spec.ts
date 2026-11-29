import { expect, test } from '@playwright/test';
import { signIn } from './support';

test('a signed-in tab survives a reload through its refresh cookie, and signing out ends it', async ({ page, context }) => {
  await signIn(page, '/fleet/hotels');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hotels' })).toBeVisible();
  const cookies = await context.cookies();
  const refresh = cookies.find((c) => c.name === 'hle_rt')!;
  expect(refresh.httpOnly).toBe(true);
  expect(refresh.sameSite).toBe('Strict');

  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: /sign out/i }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/fleet/hotels');
  await expect(page).toHaveURL(/\/login/);
});

test('the built web admin ships a content security policy that blocks injected scripts', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
  });
  await page.goto('/login');
  await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.__injected = true';
    document.head.appendChild(s);
  });
  expect(await page.evaluate(() => (window as unknown as { __injected?: boolean }).__injected)).toBeUndefined();
  expect(violations.length).toBeGreaterThan(0);
});
