import { defineConfig, devices } from '@playwright/test';

/**
 * Browser end-to-end tests: the built web admin (vite preview) against the real API on a fresh
 * database (apps/backend/scripts/test-server.ts). Build the web admin first: npm run build.
 */
export const API_PORT = Number(process.env.E2E_API_PORT ?? 4620);
export const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 4630);
export const ADMIN = { email: 'admin@hotel.test', password: 'Test-Admin-Password-2026' };

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: '../playwright-report' }]] : 'list',
  outputDir: '../test-results',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }, testIgnore: 'phone.spec.ts' },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: 'phone.spec.ts' },
  ],
  webServer: [
    {
      command: 'npm run test-server -w @hle/backend',
      cwd: '..',
      url: `http://localhost:${API_PORT}/api/v1/health`,
      env: { PORT: String(API_PORT), CORS_ORIGINS: `http://localhost:${WEB_PORT}`, TEST_ADMIN_EMAIL: ADMIN.email, TEST_ADMIN_PASSWORD: ADMIN.password },
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      command: `npx vite preview --port ${WEB_PORT} --strictPort`,
      cwd: '../apps/frontend',
      url: `http://localhost:${WEB_PORT}/login`,
      env: { VITE_API_PROXY_TARGET: `http://localhost:${API_PORT}` },
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
});
