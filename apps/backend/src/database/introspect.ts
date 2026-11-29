import { env } from '../config/env.js';
import type { DbOrTrx } from './knex.js';

/** Bookkeeping tables that are never backed up or restored. */
export const NOT_BACKED_UP = new Set(['knex_migrations', 'knex_migrations_lock', 'backups']);

export const databaseClient = (): 'sqlite' | 'postgres' => (env.DB_CLIENT === 'postgres' ? 'postgres' : 'sqlite');

/** Every application table in the current database (or PostgreSQL schema). */
export async function tableNames(conn: DbOrTrx): Promise<string[]> {
  if (databaseClient() === 'postgres') {
    const res = await conn.raw<{ rows: { tablename: string }[] }>('SELECT tablename FROM pg_tables WHERE schemaname = current_schema()');
    return res.rows.map((r) => r.tablename).sort();
  }
  const rows = await conn.raw<{ name: string }[]>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
  return rows.map((r) => r.name).sort();
}

/** Foreign keys as table → tables it references. */
async function references(conn: DbOrTrx, tables: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map(tables.map((t) => [t, new Set<string>()]));
  if (databaseClient() === 'postgres') {
    const res = await conn.raw<{ rows: { from_table: string; to_table: string }[] }>(`
      SELECT cl.relname AS from_table, ref.relname AS to_table
      FROM pg_constraint c
      JOIN pg_class cl ON cl.oid = c.conrelid
      JOIN pg_class ref ON ref.oid = c.confrelid
      JOIN pg_namespace n ON n.oid = cl.relnamespace
      WHERE c.contype = 'f' AND n.nspname = current_schema()`);
    for (const r of res.rows) out.get(r.from_table)?.add(r.to_table);
  } else {
    for (const t of tables) {
      const rows = await conn.raw<{ table: string }[]>(`PRAGMA foreign_key_list(${JSON.stringify(t)})`);
      for (const r of rows) out.get(t)!.add(r.table);
    }
  }
  return out;
}

/**
 * Tables ordered so that every table comes after the tables it references: the order to insert in,
 * and reversed, the order to delete in. References of a table to itself are left out.
 */
export async function tablesInDependencyOrder(conn: DbOrTrx): Promise<string[]> {
  const tables = (await tableNames(conn)).filter((t) => !NOT_BACKED_UP.has(t));
  const refs = await references(conn, tables);
  const ordered: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (t: string, path: string[]) => {
    if (state.get(t) === 'done') return;
    if (state.get(t) === 'visiting') throw new Error(`Foreign keys form a cycle: ${[...path, t].join(' → ')}`);
    state.set(t, 'visiting');
    for (const r of refs.get(t) ?? []) if (r !== t && refs.has(r)) visit(r, [...path, t]);
    state.set(t, 'done');
    ordered.push(t);
  };
  for (const t of tables) visit(t, []);
  return ordered;
}

/** The newest applied migration and how many there are. */
export async function schemaVersion(conn: DbOrTrx): Promise<{ version: string; migrations: number }> {
  const rows: { name: string }[] = await conn('knex_migrations').select('name').orderBy('id', 'asc');
  return { version: rows.at(-1)?.name ?? '', migrations: rows.length };
}

/** Primary-key columns of a table, in key order; rows are read in this order so pages never overlap. */
export async function primaryKey(conn: DbOrTrx, table: string): Promise<string[]> {
  if (databaseClient() === 'postgres') {
    const res = await conn.raw<{ rows: { attname: string }[] }>(
      `SELECT a.attname FROM pg_index i
       JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
       WHERE i.indrelid = (quote_ident(current_schema()) || '.' || quote_ident(?))::regclass AND i.indisprimary
       ORDER BY array_position(i.indkey, a.attnum)`,
      [table],
    );
    return res.rows.map((r) => r.attname);
  }
  const rows = await conn.raw<{ name: string; pk: number }[]>(`PRAGMA table_info(${JSON.stringify(table)})`);
  return rows.filter((r) => r.pk > 0).sort((a, b) => a.pk - b.pk).map((r) => r.name);
}

/** After rows were inserted with their ids, moves PostgreSQL id sequences past the largest id. */
export async function resetSequences(conn: DbOrTrx, tables: string[]): Promise<void> {
  if (databaseClient() !== 'postgres') return;
  const res = await conn.raw<{ rows: { table_name: string; seq: string }[] }>(`
    SELECT table_name, pg_get_serial_sequence(quote_ident(table_schema) || '.' || quote_ident(table_name), column_name) AS seq
    FROM information_schema.columns
    WHERE table_schema = current_schema() AND column_name = 'id' AND column_default LIKE 'nextval%'`);
  for (const r of res.rows) {
    if (r.seq && tables.includes(r.table_name)) await conn.raw('SELECT setval(?, COALESCE((SELECT MAX(id) FROM ??), 0) + 1, false)', [r.seq, r.table_name]);
  }
}
