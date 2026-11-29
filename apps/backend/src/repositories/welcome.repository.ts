import type { Knex } from 'knex';
import { db, type DbOrTrx } from '../database/knex.js';

export interface WelcomeScreenRow {
  hotel_id: string;
  settings: unknown;
  updated_by: string | null;
  updated_at: string | Date;
}

export interface WelcomeScreenListRow extends WelcomeScreenRow {
  updated_by_email: string | null;
}

export class WelcomeRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  withTransaction(trx: Knex.Transaction): WelcomeRepository {
    return new WelcomeRepository(trx);
  }

  async find(hotelId: string): Promise<WelcomeScreenListRow | undefined> {
    return (await this.conn('welcome_screens as w')
      .leftJoin('users as u', 'u.id', 'w.updated_by')
      .where('w.hotel_id', hotelId)
      .first('w.*', 'u.email as updated_by_email')) as WelcomeScreenListRow | undefined;
  }

  /** Saves the settings and the list of library files they use. */
  async save(row: WelcomeScreenRow, assetIds: string[]): Promise<void> {
    const values = { ...row, settings: JSON.stringify(row.settings) };
    const existing = await this.conn('welcome_screens').where({ hotel_id: row.hotel_id }).first('hotel_id');
    if (existing) await this.conn('welcome_screens').where({ hotel_id: row.hotel_id }).update(values);
    else await this.conn('welcome_screens').insert(values);
    await this.conn('welcome_screen_assets').where({ hotel_id: row.hotel_id }).delete();
    if (assetIds.length) await this.conn('welcome_screen_assets').insert(assetIds.map((asset_id) => ({ hotel_id: row.hotel_id, asset_id })));
  }

  /** Names of hotels whose welcome screen uses a library file. */
  async hotelNamesUsing(assetId: string): Promise<{ id: string; name: string }[]> {
    return (await this.conn('welcome_screen_assets as wa')
      .join('hotels as h', 'h.id', 'wa.hotel_id')
      .where('wa.asset_id', assetId)
      .orderBy('h.name')
      .select('h.id', 'h.name')) as { id: string; name: string }[];
  }
}
