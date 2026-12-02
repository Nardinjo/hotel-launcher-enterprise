import { db, type DbOrTrx } from '../database/knex.js';
import type { HotelCounts, HotelRow } from '../models/fleet.model.js';
import { applyHotelScope, type HotelScope } from '../services/hotel-scope.js';
import { paginate, whereILike, type PageRequest } from '../utils/pagination.js';

export const HOTEL_SORT_COLUMNS = { name: 'name', code: 'code', city: 'city', createdAt: 'created_at' } as const;

export interface HotelListFilter {
  search?: string;
  status?: 'active' | 'inactive';
}

const JSON_COLUMNS = ['guest_languages', 'welcome_messages'] as const;

/** JSON columns are written as text so SQLite and PostgreSQL store the same thing. */
function serialize<T extends Partial<HotelRow>>(row: T): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const c of JSON_COLUMNS) if (c in row) out[c] = row[c] === null || row[c] === undefined ? null : JSON.stringify(row[c]);
  return out;
}

export class HotelRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  findById(id: string): Promise<HotelRow | undefined> {
    return this.conn<HotelRow>('hotels').where({ id }).first();
  }

  findByWebPageKey(key: string): Promise<HotelRow | undefined> {
    return this.conn<HotelRow>('hotels').where({ web_page_key: key }).first();
  }

  findByCode(code: string): Promise<HotelRow | undefined> {
    return this.conn<HotelRow>('hotels').whereRaw('LOWER(code) = ?', [code.toLowerCase()]).first();
  }

  async insert(row: HotelRow): Promise<void> {
    await this.conn('hotels').insert(serialize(row));
  }

  async update(id: string, patch: Partial<HotelRow>): Promise<void> {
    await this.conn('hotels').where({ id }).update(serialize(patch));
  }

  async delete(id: string): Promise<number> {
    return this.conn('hotels').where({ id }).delete();
  }

  async counts(hotelIds: string[]): Promise<Map<string, HotelCounts>> {
    const map = new Map<string, HotelCounts>(hotelIds.map((id) => [id, { roomCount: 0, deviceCount: 0, onlineCount: 0 }]));
    if (!hotelIds.length) return map;
    const rooms = (await this.conn('rooms').whereIn('hotel_id', hotelIds).groupBy('hotel_id').select('hotel_id').count({ n: '*' })) as { hotel_id: string; n: number | string }[];
    for (const r of rooms) map.get(r.hotel_id)!.roomCount = Number(r.n);
    const devices = (await this.conn('devices')
      .whereIn('hotel_id', hotelIds)
      .groupBy('hotel_id', 'status')
      .select('hotel_id', 'status')
      .count({ n: '*' })) as { hotel_id: string; status: string; n: number | string }[];
    for (const d of devices) {
      const c = map.get(d.hotel_id)!;
      c.deviceCount += Number(d.n);
      if (d.status !== 'offline') c.onlineCount += Number(d.n);
    }
    return map;
  }

  list<Out>(scope: HotelScope, filter: HotelListFilter, page: PageRequest, sort: keyof typeof HOTEL_SORT_COLUMNS, order: 'asc' | 'desc', map: (rows: HotelRow[]) => Promise<Out[]>) {
    const q = applyHotelScope(this.conn('hotels').select('*'), 'id', scope);
    if (filter.status) q.where('status', filter.status);
    if (filter.search) {
      const term = filter.search;
      q.where((w) => {
        whereILike(w, 'name', term);
        whereILike(w, 'code', term);
        whereILike(w, 'city', term);
      });
    }
    return paginate<HotelRow, Out>(q, page, [{ column: HOTEL_SORT_COLUMNS[sort], order }, { column: 'id', order: 'asc' }], map);
  }
}
