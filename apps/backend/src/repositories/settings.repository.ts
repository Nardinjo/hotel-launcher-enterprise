import { db, type DbOrTrx } from '../database/knex.js';

export interface SettingRow {
  key: string;
  value: string;
  updated_at: string | Date;
  updated_by: string | null;
}

/** Stored system settings; keys without a row use their default. */
export class SettingsRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  all(): Promise<SettingRow[]> {
    return this.conn<SettingRow>('system_settings').select('*');
  }

  /** The most recent change, with the email of who made it. */
  lastChange(): Promise<{ updated_at: string | Date; email: string | null } | undefined> {
    return this.conn('system_settings as s')
      .leftJoin('users as u', 'u.id', 's.updated_by')
      .orderBy('s.updated_at', 'desc')
      .first('s.updated_at', 'u.email');
  }

  async put(row: SettingRow): Promise<void> {
    await this.conn('system_settings').insert(row).onConflict('key').merge(['value', 'updated_at', 'updated_by']);
  }
}
