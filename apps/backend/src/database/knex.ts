import fs from 'node:fs';
import path from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { env } from '../config/env.js';

export function buildKnexConfig(): Knex.Config {
  if (env.DB_CLIENT === 'postgres') {
    return {
      client: 'pg',
      connection: env.DATABASE_URL,
      pool: { min: env.DB_POOL_MIN, max: env.DB_POOL_MAX },
      ...(env.DB_SCHEMA ? { searchPath: [env.DB_SCHEMA] } : {}),
    };
  }
  const filename = env.SQLITE_FILENAME === ':memory:' ? ':memory:' : path.resolve(env.SQLITE_FILENAME);
  if (filename !== ':memory:') fs.mkdirSync(path.dirname(filename), { recursive: true });
  return {
    client: 'better-sqlite3',
    connection: { filename },
    useNullAsDefault: true,
    pool: {
      min: 1,
      max: 1,
      afterCreate: (conn: { pragma: (s: string) => void }, done: (err: Error | null, conn: unknown) => void) => {
        conn.pragma('journal_mode = WAL');
        conn.pragma('foreign_keys = ON');
        conn.pragma('busy_timeout = 5000');
        done(null, conn);
      },
    },
  };
}

export const db: Knex = knexFactory(buildKnexConfig());

export type DbOrTrx = Knex | Knex.Transaction;
