import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { signIn, unique } from './support';

test('uploads a wallpaper; the live preview shows a smaller WebP copy the browser decodes', async ({ page }) => {
  const photo = await sharp({ create: { width: 2400, height: 1350, channels: 3, background: '#1d4e89' } }).jpeg({ quality: 90 }).toBuffer();
  const name = unique('Harbour look');
  await signIn(page, '/branding');
  await page.getByRole('button', { name: 'New theme' }).click();
  await page.getByRole('dialog').getByLabel(/^Name/).fill(name);
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();

  const copies = page.waitForResponse((r) => /\/media\/.+\?w=\d+/.test(r.url()) && r.status() === 200);
  await page.getByLabel('Wallpaper files').setInputFiles({ name: 'harbour.jpg', mimeType: 'image/jpeg', buffer: photo });
  const copy = await copies;
  expect(copy.headers()['content-type']).toBe('image/webp');
  expect(Number(copy.headers()['content-length'] ?? (await copy.body()).length)).toBeLessThan(photo.length);

  // The preview's image really decoded, at the copy's size rather than the 2400 px original.
  const img = page.locator('[role=img] img').first();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
  expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeLessThan(2400);
});

test('remembers the dark theme across a reload', async ({ page }) => {
  await signIn(page, '/dashboard');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await page.keyboard.press('Escape');
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await background();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  expect(await background()).toBe(dark);
  const [r, g, b] = dark.match(/\d+/g)!.map(Number);
  expect(r! + g! + b!).toBeLessThan(150);
});
