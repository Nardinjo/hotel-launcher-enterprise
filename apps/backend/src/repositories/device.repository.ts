import { db, type DbOrTrx } from '../database/knex.js';
import type { DeviceListRow, DeviceRow } from '../models/fleet.model.js';
import { applyHotelScope, type HotelScope } from '../services/hotel-scope.js';
import { paginate, whereILike, type PageRequest } from '../utils/pagination.js';

export const DEVICE_SORT_COLUMNS = {
  name: 'devices.name',
  status: 'devices.status',
  lastSeenAt: 'devices.last_seen_at',
  model: 'devices.model',
  hotel: 'hotels.name',
  room: 'rooms.number',
  launcherVersion: 'devices.launcher_version',
} as const;

export interface DeviceListFilter {
  search?: string;
  status?: 'online' | 'offline' | 'warning';
  hotelId?: string;
  roomId?: string;
  unassigned?: boolean;
}

export class DeviceRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  withTransaction(trx: DbOrTrx): DeviceRepository {
    return new DeviceRepository(trx);
  }

  private joined() {
    return this.conn('devices')
      .leftJoin('hotels', 'hotels.id', 'devices.hotel_id')
      .leftJoin('rooms', 'rooms.id', 'devices.room_id')
      .select('devices.*', 'hotels.name as hotel_name', 'rooms.number as room_number');
  }

  findById(id: string): Promise<DeviceRow | undefined> {
    return this.conn<DeviceRow>('devices').where({ id }).first();
  }

  findDetailed(id: string): Promise<DeviceListRow | undefined> {
    return this.joined().where('devices.id', id).first();
  }

  findByHardwareId(hardwareId: string): Promise<DeviceRow | undefined> {
    return this.conn<DeviceRow>('devices').where({ hardware_id: hardwareId }).first();
  }

  async insert(row: DeviceRow): Promise<void> {
    await this.conn('devices').insert({ ...row, metrics: row.metrics === null ? null : JSON.stringify(row.metrics) });
  }

  async update(id: string, patch: Partial<DeviceRow>): Promise<void> {
    const data: Record<string, unknown> = { ...patch };
    if ('metrics' in patch) data.metrics = patch.metrics === null ? null : JSON.stringify(patch.metrics);
    await this.conn('devices').where({ id }).update(data);
  }

  async delete(id: string): Promise<number> {
    return this.conn('devices').where({ id }).delete();
  }

  /** Devices still marked online/warning whose last heartbeat is older than the cutoff. */
  async findStale(cutoffIso: string): Promise<DeviceRow[]> {
    return this.conn<DeviceRow>('devices').whereNot('status', 'offline').andWhere((w) => w.whereNull('last_seen_at').orWhere('last_seen_at', '<', cutoffIso));
  }

  async statusCountsByHotel(): Promise<{ hotel_id: string | null; status: string; n: number }[]> {
    const rows = (await this.conn('devices').groupBy('hotel_id', 'status').select('hotel_id', 'status').count({ n: '*' })) as { hotel_id: string | null; status: string; n: number | string }[];
    return rows.map((r) => ({ ...r, n: Number(r.n) }));
  }

  list<Out>(scope: HotelScope, filter: DeviceListFilter, page: PageRequest, sort: keyof typeof DEVICE_SORT_COLUMNS, order: 'asc' | 'desc', map: (rows: DeviceListRow[]) => Out[]) {
    const q = applyHotelScope(this.joined(), 'devices.hotel_id', scope);
    if (filter.status) q.where('devices.status', filter.status);
    if (filter.hotelId) q.where('devices.hotel_id', filter.hotelId);
    if (filter.roomId) q.where('devices.room_id', filter.roomId);
    if (filter.unassigned) q.whereNull('devices.room_id');
    if (filter.search) {
      const term = filter.search;
      q.where((w) => {
        whereILike(w, 'devices.name', term);
        whereILike(w, 'devices.serial', term);
        whereILike(w, 'devices.hardware_id', term);
        whereILike(w, 'devices.mac_address', term);
        whereILike(w, 'devices.ip_address', term);
        whereILike(w, 'devices.model', term);
        whereILike(w, 'rooms.number', term);
      });
    }
    return paginate<DeviceListRow, Out>(q, page, [{ column: DEVICE_SORT_COLUMNS[sort], order }, { column: 'devices.id', order: 'asc' }], map);
  }
}
