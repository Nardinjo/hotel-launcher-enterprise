/** Where the UI tests' API server listens, and its administrator (see apps/backend/scripts/test-server.ts). */
export const UI_TEST_PORT = Number(process.env.UI_TEST_PORT ?? 4610);
export const UI_TEST_ORIGIN = `http://localhost:${UI_TEST_PORT}`;
export const UI_TEST_ADMIN = { email: 'admin@hotel.test', password: 'Test-Admin-Password-2026' };
