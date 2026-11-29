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
  tag?: string;
  manufacturer?: string;
  model?: string;
  launcherVersion?: string;
  androidVersion?: string;
}

const FACET_COLUMNS = {
  manufacturers: 'devices.manufacturer',
  models: 'devices.model',
  launcherVersions: 'devices.launcher_version',
  androidVersions: 'devices.android_version',
} as const;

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

  findDetailedMany(ids: string[]): Promise<DeviceListRow[]> {
    return ids.length ? this.joined().whereIn('devices.id', ids) : Promise.resolve([]);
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

  private filtered(scope: HotelScope, filter: DeviceListFilter) {
    const q = applyHotelScope(this.joined(), 'devices.hotel_id', scope);
    if (filter.tag) q.whereExists((s) => s.select(this.conn.raw('1')).from('device_tags').whereRaw('device_tags.device_id = devices.id').andWhere('device_tags.tag', filter.tag!));
    if (filter.manufacturer !== undefined) q.where('devices.manufacturer', filter.manufacturer);
    if (filter.model !== undefined) q.where('devices.model', filter.model);
    if (filter.launcherVersion !== undefined) q.where('devices.launcher_version', filter.launcherVersion);
    if (filter.androidVersion !== undefined) q.where('devices.android_version', filter.androidVersion);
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
    return q;
  }

  list<Out>(scope: HotelScope, filter: DeviceListFilter, page: PageRequest, sort: keyof typeof DEVICE_SORT_COLUMNS, order: 'asc' | 'desc', map: (rows: DeviceListRow[]) => Promise<Out[]> | Out[]) {
    const q = this.filtered(scope, filter);
    return paginate<DeviceListRow, Out>(q, page, [{ column: DEVICE_SORT_COLUMNS[sort], order }, { column: 'devices.id', order: 'asc' }], map);
  }

  /** Every matching device, for export; capped so one request cannot exhaust memory. */
  async all(scope: HotelScope, filter: DeviceListFilter, limit: number): Promise<DeviceListRow[]> {
    return (await this.filtered(scope, filter).orderBy([{ column: 'hotels.name', order: 'asc' }, { column: 'rooms.number', order: 'asc' }, { column: 'devices.name', order: 'asc' }]).limit(limit)) as DeviceListRow[];
  }

  /** Distinct inventory values with counts, within the user's hotels and an optional hotel. */
  async facets(scope: HotelScope, hotelId: string | undefined): Promise<Record<keyof typeof FACET_COLUMNS | 'tags', { value: string; count: number }[]>> {
    const base = () => {
      const q = applyHotelScope(this.conn('devices'), 'devices.hotel_id', scope);
      if (hotelId) q.where('devices.hotel_id', hotelId);
      return q;
    };
    const out = {} as Record<keyof typeof FACET_COLUMNS | 'tags', { value: string; count: number }[]>;
    const toFacets = (rows: { value: string; n: number | string }[]) => rows.map((r) => ({ value: r.value, count: Number(r.n) }));
    for (const [key, column] of Object.entries(FACET_COLUMNS) as [keyof typeof FACET_COLUMNS, string][]) {
      const rows = (await base().select(`${column} as value`).count({ n: '*' }).groupBy(column).orderBy([{ column: 'n', order: 'desc' }, { column: 'value', order: 'asc' }]).limit(100)) as { value: string; n: number | string }[];
      out[key] = toFacets(rows);
    }
    const tagRows = (await base()
      .join('device_tags', 'device_tags.device_id', 'devices.id')
      .select('device_tags.tag as value')
      .count({ n: '*' })
      .groupBy('device_tags.tag')
      .orderBy('device_tags.tag')
      .limit(500)) as { value: string; n: number | string }[];
    out.tags = toFacets(tagRows);
    return out;
  }

  /** Ids among these that exist and are visible within the scope. */
  async visibleIds(scope: HotelScope, ids: string[]): Promise<DeviceRow[]> {
    return (await applyHotelScope(this.conn('devices'), 'devices.hotel_id', scope).whereIn('devices.id', ids).select('devices.*')) as DeviceRow[];
  }
}
