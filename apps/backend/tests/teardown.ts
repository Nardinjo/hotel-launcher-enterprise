import { rmSync } from 'node:fs';
import { afterAll } from 'vitest';
import { db } from '../src/database/knex.js';

afterAll(async () => {
  if (process.env.DB_CLIENT === 'postgres' && process.env.DB_SCHEMA) {
    await db.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [process.env.DB_SCHEMA]);
  }
  await db.destroy();
  if (process.env.MEDIA_DIR?.includes('hle-media-')) rmSync(process.env.MEDIA_DIR, { recursive: true, force: true });
});
