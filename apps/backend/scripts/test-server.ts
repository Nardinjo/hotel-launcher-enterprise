/**
 * Starts the real API on a fresh, throwaway database and data folders, with a known administrator,
 * for the web admin's UI tests, the browser end-to-end tests and the stress test. Everything it
 * makes lives in a new temporary folder, so runs never touch development data.
 *
 *   PORT=4610 npm run test-server -w @hle/backend
 *
 * TEST_ADMIN_EMAIL and TEST_ADMIN_PASSWORD set the administrator (defaults below). With
 * TEST_DATABASE_URL it uses that PostgreSQL database, in a schema of its own. NODE_ENV defaults to
 * "test", which turns rate limits off; the stress test sets it to "production" to keep them.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export const TEST_ADMIN = {
  email: process.env.TEST_ADMIN_EMAIL || 'admin@hotel.test',
  password: process.env.TEST_ADMIN_PASSWORD || 'Test-Admin-Password-2026',
};

const dir = mkdtempSync(path.join(tmpdir(), 'hle-test-server-'));
const set = (key: string, value: string) => {
  if (process.env[key] === undefined || process.env[key] === '') process.env[key] = value;
};

set('NODE_ENV', 'test');
set('LOG_LEVEL', 'warn');
if (process.env.TEST_DATABASE_URL) {
  process.env.DB_CLIENT = 'postgres';
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.DB_SCHEMA = `test_server_${process.pid}_${Date.now().toString(36)}`;
} else {
  process.env.DB_CLIENT = 'sqlite';
  process.env.SQLITE_FILENAME = path.join(dir, 'hle.sqlite');
}
set('JWT_ACCESS_SECRET', randomBytes(48).toString('base64'));
set('DATA_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
process.env.MEDIA_DIR = path.join(dir, 'media');
process.env.APP_STORAGE_DIR = path.join(dir, 'apps');
process.env.BACKUP_DIR = path.join(dir, 'backups');
process.env.BOOTSTRAP_ADMIN_EMAIL = TEST_ADMIN.email;
process.env.BOOTSTRAP_ADMIN_PASSWORD = TEST_ADMIN.password;
process.env.BOOTSTRAP_ADMIN_NAME = 'Test Administrator';

console.log(`Test server data in ${dir}`);
await import('../src/server.js');
