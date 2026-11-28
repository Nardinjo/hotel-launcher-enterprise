import type { PermissionDefinition } from '@hle/shared';
import { db, type DbOrTrx } from '../database/knex.js';

export class PermissionRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  async keys(): Promise<string[]> {
    const rows = (await this.conn('permissions').select('key')) as { key: string }[];
    return rows.map((r) => r.key);
  }

  /** Upserts the catalog and removes permissions that no longer exist in code. */
  async sync(definitions: PermissionDefinition[]): Promise<void> {
    const rows = definitions.map((d) => ({ key: d.key, group: d.group, description: d.description }));
    if (rows.length) await this.conn('permissions').insert(rows).onConflict('key').merge(['group', 'description']);
    await this.conn('permissions').whereNotIn('key', rows.map((r) => r.key)).delete();
  }
}
