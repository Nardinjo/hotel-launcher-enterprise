import type { Knex } from 'knex';
import { db, type DbOrTrx } from '../database/knex.js';

export interface WakeUpAlarmRow {
  id: string;
  hotel_id: string;
  room_id: string;
  time: string;
  next_date: string;
  repeat_daily: boolean | number;
  set_by: 'guest' | 'staff';
  set_by_user: string | null;
  last_rang_at: string | Date | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface WakeUpAlarmListRow extends WakeUpAlarmRow {
  room_number: string;
  set_by_email: string | null;
  guest_name: string | null;
}

export class WakeUpAlarmRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  withTransaction(trx: Knex.Transaction): WakeUpAlarmRepository {
    return new WakeUpAlarmRepository(trx);
  }

  private base() {
    return this.conn('wake_up_alarms as a')
      .join('rooms as r', 'r.id', 'a.room_id')
      .leftJoin('users as u', 'u.id', 'a.set_by_user')
      .leftJoin('room_stays as s', (j) => j.on('s.room_id', 'a.room_id').andOnNull('s.checked_out_at'))
      .select('a.*', 'r.number as room_number', 'u.email as set_by_email', 's.guest_name as guest_name');
  }

  async listForHotel(hotelId: string): Promise<WakeUpAlarmListRow[]> {
    return (await this.base().where('a.hotel_id', hotelId).orderBy([{ column: 'a.next_date' }, { column: 'a.time' }, { column: 'r.number' }])) as WakeUpAlarmListRow[];
  }

  async findForRoom(roomId: string): Promise<WakeUpAlarmListRow | undefined> {
    return (await this.base().where('a.room_id', roomId).first()) as WakeUpAlarmListRow | undefined;
  }

  /** Replaces the room's alarm. */
  async upsert(row: WakeUpAlarmRow): Promise<void> {
    await this.conn('wake_up_alarms').where({ room_id: row.room_id }).delete();
    await this.conn('wake_up_alarms').insert(row);
  }

  async update(id: string, patch: Partial<WakeUpAlarmRow>): Promise<void> {
    await this.conn('wake_up_alarms').where({ id }).update(patch);
  }

  async deleteById(id: string): Promise<void> {
    await this.conn('wake_up_alarms').where({ id }).delete();
  }

  /** Returns whether there was one. */
  async deleteForRoom(roomId: string): Promise<boolean> {
    return (await this.conn('wake_up_alarms').where({ room_id: roomId }).delete()) > 0;
  }
}
