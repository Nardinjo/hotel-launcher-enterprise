import { db, type DbOrTrx } from '../database/knex.js';

export interface BackupRow {
  id: string;
  file_name: string;
  kind: string;
  note: string;
  size_bytes: number | string;
  tables: number;
  rows: number | string;
  database_client: string;
  schema_version: string;
  created_by_email: string | null;
  created_at: string | Date;
}

export class BackupRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  list(): Promise<BackupRow[]> {
    return this.conn<BackupRow>('backups').orderBy('created_at', 'desc');
  }

  find(id: string): Promise<BackupRow | undefined> {
    return this.conn<BackupRow>('backups').where('id', id).first();
  }

  async insert(row: BackupRow): Promise<void> {
    await this.conn('backups').insert(row);
  }

  async delete(id: string): Promise<void> {
    await this.conn('backups').where('id', id).delete();
  }

  /** Scheduled backups beyond the newest `keep`, oldest first. */
  scheduledBeyond(keep: number): Promise<BackupRow[]> {
    return this.conn<BackupRow>('backups').where('kind', 'scheduled').orderBy('created_at', 'desc').offset(keep).limit(1000);
  }

  latest(kind?: string): Promise<BackupRow | undefined> {
    const q = this.conn<BackupRow>('backups').orderBy('created_at', 'desc');
    if (kind) q.where('kind', kind);
    return q.first();
  }

  async count(): Promise<number> {
    const row = await this.conn('backups').count<{ n: number | string }[]>({ n: '*' }).first();
    return Number(row?.n ?? 0);
  }
}
