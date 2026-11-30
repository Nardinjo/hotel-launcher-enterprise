import { db, type DbOrTrx } from '../database/knex.js';
import { applyHotelScope, type HotelScope } from '../services/hotel-scope.js';
import { paginate, type PageRequest } from '../utils/pagination.js';

export interface AssistSessionRow {
  id: string;
  device_id: string;
  hotel_id: string | null;
  started_by: string | null;
  status: string;
  consent: string;
  started_at: string | Date;
  ended_at: string | Date | null;
  end_reason: string | null;
  key_count: number;
  capabilities: string | null;
  logs?: string | null;
  logs_collected_at: string | Date | null;
}

export interface AssistSessionListRow extends AssistSessionRow {
  device_name: string;
  hotel_name: string | null;
  room_number: string | null;
  started_by_name: string | null;
  logs_bytes: number | string | null;
}

export interface AssistListFilter {
  deviceId?: string;
  open?: boolean;
}

export class AssistRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  /** Sessions with names, without the log text itself. */
  private joined() {
    return this.conn('assist_sessions as s')
      .join('devices', 'devices.id', 's.device_id')
      .leftJoin('hotels', 'hotels.id', 's.hotel_id')
      .leftJoin('rooms', 'rooms.id', 'devices.room_id')
      .leftJoin('users', 'users.id', 's.started_by')
      .select(
        's.id', 's.device_id', 's.hotel_id', 's.started_by', 's.status', 's.consent', 's.started_at', 's.ended_at', 's.end_reason',
        's.key_count', 's.capabilities', 's.logs_collected_at',
        'devices.name as device_name', 'hotels.name as hotel_name', 'rooms.number as room_number', 'users.full_name as started_by_name',
        this.conn.raw('LENGTH(s.logs) as logs_bytes'),
      );
  }

  find(id: string): Promise<AssistSessionListRow | undefined> {
    return this.joined().where('s.id', id).first();
  }

  openForDevice(deviceId: string): Promise<AssistSessionListRow | undefined> {
    return this.joined().where('s.device_id', deviceId).whereNot('s.status', 'ended').first();
  }

  /** Whether the guest allowed a session on this TV at or after `since` (the start of their stay). */
  async guestAllowedSince(deviceId: string, since: string): Promise<boolean> {
    const row = await this.conn('assist_sessions').where({ device_id: deviceId }).whereIn('consent', ['granted', 'granted_earlier']).where('started_at', '>=', since).first('id');
    return Boolean(row);
  }

  open(): Promise<AssistSessionListRow[]> {
    return this.joined().whereNot('s.status', 'ended');
  }

  list<Out>(scope: HotelScope, filter: AssistListFilter, page: PageRequest, map: (rows: AssistSessionListRow[]) => Out[]) {
    const q = applyHotelScope(this.joined(), 's.hotel_id', scope);
    if (filter.deviceId) q.where('s.device_id', filter.deviceId);
    if (filter.open) q.whereNot('s.status', 'ended');
    return paginate<AssistSessionListRow, Out>(q, page, [{ column: 's.started_at', order: 'desc' }, { column: 's.id', order: 'desc' }], map);
  }

  async logs(id: string): Promise<string | null> {
    const row = (await this.conn('assist_sessions').where({ id }).first('logs')) as { logs: string | null } | undefined;
    return row?.logs ?? null;
  }

  async insert(row: AssistSessionRow): Promise<void> {
    await this.conn('assist_sessions').insert(row);
  }

  /** Updates a session unless it has ended; false when it had. */
  async updateOpen(id: string, patch: Partial<AssistSessionRow>): Promise<boolean> {
    return (await this.conn('assist_sessions').where({ id }).whereNot('status', 'ended').update(patch)) > 0;
  }

  async addKey(id: string): Promise<void> {
    await this.conn('assist_sessions').where({ id }).increment('key_count', 1);
  }
}
