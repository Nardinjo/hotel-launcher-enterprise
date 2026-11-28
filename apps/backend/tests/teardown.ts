import { rmSync } from 'node:fs';
import { afterAll } from 'vitest';
import { db } from '../src/database/knex.js';

/** Background work from the last test can still hold locks in the schema; Postgres then reports a deadlock (40P01). */
async function dropSchema(schema: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await db.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
      return;
    } catch (err) {
      if ((err as { code?: string }).code !== '40P01' || attempt >= 5) throw err;
      await new Promise((r) => setTimeout(r, 200 * attempt));
    }
  }
}

afterAll(async () => {
  if (process.env.DB_CLIENT === 'postgres' && process.env.DB_SCHEMA) await dropSchema(process.env.DB_SCHEMA);
  await db.destroy();
  if (process.env.MEDIA_DIR?.includes('hle-media-')) rmSync(process.env.MEDIA_DIR, { recursive: true, force: true });
});
