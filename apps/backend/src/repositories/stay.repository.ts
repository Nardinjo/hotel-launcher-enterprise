import { db, type DbOrTrx } from '../database/knex.js';
import type { RoomStayListRow, RoomStayRow } from '../models/fleet.model.js';
import { paginate, type PageRequest } from '../utils/pagination.js';

export class StayRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  private base() {
    return this.conn('room_stays as s')
      .leftJoin('users as ci', 'ci.id', 's.checked_in_by')
      .leftJoin('users as co', 'co.id', 's.checked_out_by')
      .select('s.*', 'ci.email as checked_in_by_email', 'co.email as checked_out_by_email');
  }

  findOpen(roomId: string): Promise<RoomStayListRow | undefined> {
    return this.base().where('s.room_id', roomId).whereNull('s.checked_out_at').first();
  }

  async openForRooms(roomIds: string[]): Promise<Map<string, RoomStayListRow>> {
    if (!roomIds.length) return new Map();
    const rows = (await this.base().whereIn('s.room_id', roomIds).whereNull('s.checked_out_at')) as RoomStayListRow[];
    return new Map(rows.map((r) => [r.room_id, r]));
  }

  findById(id: string): Promise<RoomStayListRow | undefined> {
    return this.base().where('s.id', id).first();
  }

  async insert(row: RoomStayRow): Promise<void> {
    await this.conn('room_stays').insert(row);
  }

  async update(id: string, patch: Partial<RoomStayRow>): Promise<void> {
    await this.conn('room_stays').where({ id }).update(patch);
  }

  listForRoom<Out>(roomId: string, page: PageRequest, map: (rows: RoomStayListRow[]) => Promise<Out[]>) {
    return paginate<RoomStayListRow, Out>(this.base().where('s.room_id', roomId), page, [{ column: 's.checked_in_at', order: 'desc' }, { column: 's.id', order: 'asc' }], map);
  }
}
