import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
if (process.env.TEST_DATABASE_URL) {
  // Each test file runs in its own process and gets its own schema.
  process.env.DB_CLIENT = 'postgres';
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.DB_SCHEMA = `test_${process.pid}_${Date.now().toString(36)}`;
  process.env.DB_POOL_MIN = '0';
  process.env.DB_POOL_MAX = '5';
} else {
  process.env.SQLITE_FILENAME = ':memory:';
  process.env.DB_CLIENT = 'sqlite';
}
process.env.JWT_ACCESS_SECRET = 'test-secret-that-is-long-enough-for-hs256-signing';
process.env.LOGIN_MAX_FAILED_ATTEMPTS = '3';
process.env.LOGIN_LOCKOUT_MINUTES = '15';
process.env.BOOTSTRAP_ADMIN_EMAIL = '';
process.env.BOOTSTRAP_ADMIN_PASSWORD = '';
process.env.MEDIA_DIR = mkdtempSync(path.join(tmpdir(), 'hle-media-'));
process.env.APP_STORAGE_DIR = mkdtempSync(path.join(tmpdir(), 'hle-apps-'));
process.env.BACKUP_DIR = mkdtempSync(path.join(tmpdir(), 'hle-backups-'));
