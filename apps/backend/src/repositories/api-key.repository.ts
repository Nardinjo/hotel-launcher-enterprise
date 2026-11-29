import { db, type DbOrTrx } from '../database/knex.js';

type Ts = string | Date;

export interface ApiKeyRow {
  id: string;
  name: string;
  prefix: string;
  secret_hash: string;
  permissions: string;
  all_hotels: boolean | number;
  created_by: string;
  created_at: Ts;
  expires_at: Ts | null;
  last_used_at: Ts | null;
  last_used_ip: string | null;
  revoked_at: Ts | null;
  revoked_by: string | null;
}

export interface ApiKeyListRow extends ApiKeyRow {
  created_by_email: string | null;
}

export class ApiKeyRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  private joined() {
    return this.conn('api_keys as k').leftJoin('users as u', 'u.id', 'k.created_by').select('k.*', 'u.email as created_by_email');
  }

  /** Newest first; revoked keys after the others. */
  list(): Promise<ApiKeyListRow[]> {
    return this.joined().orderByRaw('CASE WHEN k.revoked_at IS NULL THEN 0 ELSE 1 END').orderBy('k.created_at', 'desc');
  }

  find(id: string): Promise<ApiKeyListRow | undefined> {
    return this.joined().where('k.id', id).first();
  }

  findByPrefix(prefix: string): Promise<ApiKeyRow | undefined> {
    return this.conn<ApiKeyRow>('api_keys').where('prefix', prefix).first();
  }

  async insert(row: ApiKeyRow, hotelIds: string[]): Promise<void> {
    await this.conn('api_keys').insert(row);
    if (hotelIds.length) await this.conn('api_key_hotels').insert(hotelIds.map((hotel_id) => ({ api_key_id: row.id, hotel_id })));
  }

  async update(id: string, patch: Partial<ApiKeyRow>): Promise<void> {
    await this.conn('api_keys').where('id', id).update(patch);
  }

  /** Hotels of each key, with names. */
  async hotels(keyIds: string[]): Promise<Map<string, { id: string; name: string }[]>> {
    const out = new Map<string, { id: string; name: string }[]>();
    if (!keyIds.length) return out;
    const rows: { api_key_id: string; id: string; name: string }[] = await this.conn('api_key_hotels as kh')
      .join('hotels as h', 'h.id', 'kh.hotel_id')
      .whereIn('kh.api_key_id', keyIds)
      .orderBy('h.name')
      .select('kh.api_key_id', 'h.id', 'h.name');
    for (const r of rows) out.set(r.api_key_id, [...(out.get(r.api_key_id) ?? []), { id: r.id, name: r.name }]);
    return out;
  }

  async hotelIds(keyId: string): Promise<string[]> {
    const rows: { hotel_id: string }[] = await this.conn('api_key_hotels').where('api_key_id', keyId).select('hotel_id');
    return rows.map((r) => r.hotel_id);
  }

  async activeCount(nowIso: string): Promise<number> {
    const row = await this.conn('api_keys')
      .whereNull('revoked_at')
      .andWhere((q) => q.whereNull('expires_at').orWhere('expires_at', '>', nowIso))
      .count<{ n: number | string }[]>({ n: '*' })
      .first();
    return Number(row?.n ?? 0);
  }
}
