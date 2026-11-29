import { expect, test } from '@playwright/test';
import { connectTv, hotelWithTvs, signIn, unique } from './support';

test('the dashboard and TV list update live, without reloading, as TVs connect and drop off', async ({ page }) => {
  const { hotel, tvs } = await hotelWithTvs(3, unique('Live Hotel'));
  await signIn(page, '/dashboard');
  await expect(page.getByText('Live: updates as TVs report in.')).toBeVisible();
  const online = page.getByText('TVs online').locator('xpath=ancestor::*[contains(@class,"MuiCard-root")][1]');
  const count = async () => Number((await online.innerText()).match(/(\d+) \/ \d+/)![1]);
  const before = await count();

  const connected = [];
  for (const tv of tvs) connected.push(await connectTv(tv));
  await expect.poll(count, { timeout: 15_000 }).toBe(before + 3);

  // The hotel's TV tab shows them online; one drops off and it shows within the batching second.
  await page.goto('/fleet/hotels');
  await page.getByText(hotel.name).click();
  await page.getByRole('tab', { name: /^TVs/ }).click();
  await expect(page.getByText('Online', { exact: true })).toHaveCount(3);
  connected[0]!.close();
  await expect(page.getByText('Online', { exact: true })).toHaveCount(2, { timeout: 15_000 });
  for (const c of connected) c.close();
});

test('exports a hotel’s rooms as a CSV file the browser downloads', async ({ page }) => {
  const { hotel } = await hotelWithTvs(0, unique('Export Hotel'));
  await signIn(page, '/fleet/hotels');
  await page.getByText(hotel.name).click();
  await page.getByRole('button', { name: 'Add room' }).click();
  await page.getByRole('dialog').getByLabel(/Room number/).fill('204');
  await page.getByRole('dialog').getByRole('button', { name: 'Add room' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.csv$/);
  const text = await (await file.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8'));
  expect(text.split(/\r?\n/)[0]).toMatch(/number/i);
  expect(text).toContain('204');
});
