import { db, type DbOrTrx } from '../database/knex.js';
import type { RoomRow } from '../models/fleet.model.js';
import { paginate, whereILike, type PageRequest } from '../utils/pagination.js';

export const ROOM_SORT_COLUMNS = { number: 'number', floor: 'floor', roomType: 'room_type', status: 'status' } as const;

export interface RoomListFilter {
  search?: string;
  status?: string;
  occupied?: boolean;
  floor?: string;
}

export class RoomRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  findById(id: string): Promise<RoomRow | undefined> {
    return this.conn<RoomRow>('rooms').where({ id }).first();
  }

  findByNumber(hotelId: string, number: string): Promise<RoomRow | undefined> {
    return this.conn<RoomRow>('rooms').where({ hotel_id: hotelId, number }).first();
  }

  async insert(row: RoomRow): Promise<void> {
    await this.conn('rooms').insert(row);
  }

  async update(id: string, patch: Partial<RoomRow>): Promise<void> {
    await this.conn('rooms').where({ id }).update(patch);
  }

  async delete(id: string): Promise<number> {
    return this.conn('rooms').where({ id }).delete();
  }

  async deviceCounts(roomIds: string[]): Promise<Map<string, { deviceCount: number; onlineDeviceCount: number }>> {
    const map = new Map(roomIds.map((id) => [id, { deviceCount: 0, onlineDeviceCount: 0 }]));
    if (!roomIds.length) return map;
    const rows = (await this.conn('devices').whereIn('room_id', roomIds).groupBy('room_id', 'status').select('room_id', 'status').count({ n: '*' })) as {
      room_id: string;
      status: string;
      n: number | string;
    }[];
    for (const r of rows) {
      const c = map.get(r.room_id)!;
      c.deviceCount += Number(r.n);
      if (r.status !== 'offline') c.onlineDeviceCount += Number(r.n);
    }
    return map;
  }

  list<Out>(hotelId: string, filter: RoomListFilter, page: PageRequest, sort: keyof typeof ROOM_SORT_COLUMNS, order: 'asc' | 'desc', map: (rows: RoomRow[]) => Promise<Out[]>) {
    const q = this.conn('rooms').select('*').where('hotel_id', hotelId);
    if (filter.status) q.where('status', filter.status);
    if (filter.occupied !== undefined) q.where('occupied', filter.occupied);
    if (filter.floor) q.where('floor', filter.floor);
    if (filter.search) {
      const term = filter.search;
      q.where((w) => {
        whereILike(w, 'number', term);
        whereILike(w, 'room_type', term);
      });
    }
    return paginate<RoomRow, Out>(q, page, [{ column: ROOM_SORT_COLUMNS[sort], order }, { column: 'id', order: 'asc' }], map);
  }
}
