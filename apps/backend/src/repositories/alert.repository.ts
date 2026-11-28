import { db, type DbOrTrx } from '../database/knex.js';
import type { AlertListRow, AlertRow } from '../models/fleet.model.js';
import { applyHotelScope, type HotelScope } from '../services/hotel-scope.js';
import { paginate, type PageRequest } from '../utils/pagination.js';

export interface AlertListFilter {
  status?: 'open' | 'acknowledged' | 'resolved' | 'active';
  severity?: 'info' | 'warning' | 'critical';
  hotelId?: string;
  deviceId?: string;
}

export class AlertRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  private joined() {
    return this.conn('alerts')
      .leftJoin('hotels', 'hotels.id', 'alerts.hotel_id')
      .leftJoin('devices', 'devices.id', 'alerts.device_id')
      .select('alerts.*', 'hotels.name as hotel_name', 'devices.name as device_name');
  }

  findDetailed(id: string): Promise<AlertListRow | undefined> {
    return this.joined().where('alerts.id', id).first();
  }

  /** The unresolved alert of a type for a device, if any (used to avoid duplicates). */
  findActive(deviceId: string, type: string): Promise<AlertRow | undefined> {
    return this.conn<AlertRow>('alerts').where({ device_id: deviceId, type }).whereNot('status', 'resolved').first();
  }

  /** The unresolved hotel-wide alert (no TV) of a type, if any. */
  findActiveForHotel(hotelId: string, type: string): Promise<AlertRow | undefined> {
    return this.conn<AlertRow>('alerts').where({ hotel_id: hotelId, type }).whereNull('device_id').whereNot('status', 'resolved').first();
  }

  /** Unresolved alerts of the given types. */
  activeOfTypes(types: string[]): Promise<AlertRow[]> {
    return this.conn<AlertRow>('alerts').whereIn('type', types).whereNot('status', 'resolved');
  }

  async insert(row: AlertRow): Promise<void> {
    await this.conn('alerts').insert({ ...row, details: row.details === null ? null : JSON.stringify(row.details) });
  }

  async update(id: string, patch: Partial<AlertRow>): Promise<void> {
    await this.conn('alerts').where({ id }).update(patch);
  }

  async countActive(scope: HotelScope): Promise<{ open: number; critical: number }> {
    const rows = (await applyHotelScope(this.conn('alerts').whereNot('status', 'resolved'), 'hotel_id', scope)
      .groupBy('severity')
      .select('severity')
      .count({ n: '*' })) as { severity: string; n: number | string }[];
    let open = 0;
    let critical = 0;
    for (const r of rows) {
      open += Number(r.n);
      if (r.severity === 'critical') critical += Number(r.n);
    }
    return { open, critical };
  }

  list<Out>(scope: HotelScope, filter: AlertListFilter, page: PageRequest, map: (rows: AlertListRow[]) => Out[]) {
    const q = applyHotelScope(this.joined(), 'alerts.hotel_id', scope);
    if (filter.status === 'active') q.whereNot('alerts.status', 'resolved');
    else if (filter.status) q.where('alerts.status', filter.status);
    if (filter.severity) q.where('alerts.severity', filter.severity);
    if (filter.hotelId) q.where('alerts.hotel_id', filter.hotelId);
    if (filter.deviceId) q.where('alerts.device_id', filter.deviceId);
    return paginate<AlertListRow, Out>(q, page, [{ column: 'alerts.raised_at', order: 'desc' }, { column: 'alerts.id', order: 'desc' }], map);
  }
}
