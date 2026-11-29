import { expect, type Page } from '@playwright/test';
import { AdminClient } from '../apps/backend/scripts/lib/admin-client';
import { connectTv as connectSharedTv, hotelWithTvs as makeHotel, unique } from '../apps/backend/scripts/lib/fixtures';
import type { DeviceRegistrationResponse } from '@hle/shared';
import { ADMIN, API_PORT } from './playwright.config';

export const API_ORIGIN = `http://localhost:${API_PORT}`;
export { unique };

/** Signs in through the sign-in page as the administrator. */
export async function signIn(page: Page, path = '/') {
  await page.goto(path);
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Password', { exact: true }).fill(ADMIN.password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

let admin: Promise<AdminClient> | null = null;
export const adminClient = () => (admin ??= AdminClient.signIn(API_ORIGIN, ADMIN.email, ADMIN.password));

export const hotelWithTvs = async (count: number, name?: string) => makeHotel(await adminClient(), count, name);
export const connectTv = (tv: DeviceRegistrationResponse) => connectSharedTv(API_ORIGIN, tv);
