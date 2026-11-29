import { db, type DbOrTrx } from '../database/knex.js';
import { applyHotelScope, type HotelScope } from '../services/hotel-scope.js';
import { secretBox } from '../security/secret-box.js';
import { ACTIVE_ALERT_STATUSES } from './alert.repository.js';

export interface AlertRuleRow {
  scope: string;
  hotel_id: string | null;
  type: string;
  enabled: boolean | number;
  severity: string;
  threshold: number;
  updated_by: string | null;
  updated_at: string | Date;
}

export interface MaintenanceRow {
  id: string;
  hotel_id: string;
  starts_at: string | Date;
  ends_at: string | Date;
  reason: string;
  created_by: string | null;
  created_at: string | Date;
}

export interface MaintenanceListRow extends MaintenanceRow {
  hotel_name: string;
  created_by_email: string | null;
}

export interface ChannelRow {
  id: string;
  name: string;
  kind: string;
  url: string | null;
  secret: string | null;
  emails: string;
  min_severity: string;
  notify_resolved: boolean | number;
  enabled: boolean | number;
  created_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface DeliveryRow {
  id: string;
  channel_id: string;
  alert_id: string | null;
  event: string;
  status: string;
  attempts: number;
  error: string | null;
  created_at: string | Date;
}

export interface DeliveryListRow extends DeliveryRow {
  channel_name: string;
  alert_message: string | null;
}

/** Alert facts for the overview, kept small so a period's worth can be read at once. */
export interface AlertFactRow {
  type: string;
  severity: string;
  device_id: string | null;
  raised_at: string | Date;
  resolved_at: string | Date | null;
}

const openChannel = (r: ChannelRow): ChannelRow => ({ ...r, url: secretBox.open(r.url), secret: secretBox.open(r.secret) });
function sealChannel<T extends Partial<ChannelRow>>(r: T): T {
  return { ...r, ...(r.url !== undefined ? { url: secretBox.seal(r.url) } : {}), ...(r.secret !== undefined ? { secret: secretBox.seal(r.secret) } : {}) };
}

export class MonitoringRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  // ---- Rules ----

  rules(): Promise<AlertRuleRow[]> {
    return this.conn<AlertRuleRow>('alert_rules').select('*');
  }

  /** Replaces the rules of one scope ('default' or a hotel id). */
  async replaceRules(scope: string, hotelId: string | null, rows: Omit<AlertRuleRow, 'scope' | 'hotel_id'>[]): Promise<void> {
    await this.conn('alert_rules').where({ scope }).delete();
    if (rows.length) await this.conn('alert_rules').insert(rows.map((r) => ({ ...r, scope, hotel_id: hotelId })));
  }

  // ---- Maintenance ----

  private maintenanceJoined() {
    return this.conn('maintenance_windows')
      .join('hotels', 'hotels.id', 'maintenance_windows.hotel_id')
      .leftJoin('users', 'users.id', 'maintenance_windows.created_by')
      .select('maintenance_windows.*', 'hotels.name as hotel_name', 'users.email as created_by_email');
  }

  /** Windows that end after `since`, soonest first. */
  maintenance(scope: HotelScope, since: string, hotelId?: string): Promise<MaintenanceListRow[]> {
    const q = applyHotelScope(this.maintenanceJoined(), 'maintenance_windows.hotel_id', scope).where('maintenance_windows.ends_at', '>', since);
    if (hotelId) q.where('maintenance_windows.hotel_id', hotelId);
    return q.orderBy('maintenance_windows.starts_at', 'asc');
  }

  maintenanceWindow(id: string): Promise<MaintenanceListRow | undefined> {
    return this.maintenanceJoined().where('maintenance_windows.id', id).first();
  }

  /** Hotels in a window now, with the latest end of their current windows. */
  async activeMaintenance(now: string): Promise<Map<string, string>> {
    const rows = (await this.conn('maintenance_windows')
      .where('starts_at', '<=', now)
      .andWhere('ends_at', '>', now)
      .groupBy('hotel_id')
      .select('hotel_id')
      .max({ ends_at: 'ends_at' })) as { hotel_id: string; ends_at: string | Date }[];
    return new Map(rows.map((r) => [r.hotel_id, r.ends_at instanceof Date ? r.ends_at.toISOString() : String(r.ends_at)]));
  }

  async insertMaintenance(row: MaintenanceRow): Promise<void> {
    await this.conn('maintenance_windows').insert(row);
  }

  async updateMaintenance(id: string, patch: Partial<MaintenanceRow>): Promise<void> {
    await this.conn('maintenance_windows').where({ id }).update(patch);
  }

  async deleteMaintenance(id: string): Promise<void> {
    await this.conn('maintenance_windows').where({ id }).delete();
  }

  // ---- Channels ----

  // Webhook URLs often carry an access token, and the signing key is a secret: both are stored encrypted.
  async channels(): Promise<ChannelRow[]> {
    return ((await this.conn<ChannelRow>('notification_channels').orderBy('name', 'asc')) as ChannelRow[]).map(openChannel);
  }

  async channel(id: string): Promise<ChannelRow | undefined> {
    const row = (await this.conn<ChannelRow>('notification_channels').where({ id }).first()) as ChannelRow | undefined;
    return row && openChannel(row);
  }

  async channelHotels(ids: string[]): Promise<Map<string, { id: string; name: string }[]>> {
    const out = new Map<string, { id: string; name: string }[]>();
    if (!ids.length) return out;
    const rows = (await this.conn('notification_channel_hotels')
      .join('hotels', 'hotels.id', 'notification_channel_hotels.hotel_id')
      .whereIn('notification_channel_hotels.channel_id', ids)
      .orderBy('hotels.name', 'asc')
      .select('notification_channel_hotels.channel_id', 'hotels.id', 'hotels.name')) as { channel_id: string; id: string; name: string }[];
    for (const r of rows) out.set(r.channel_id, [...(out.get(r.channel_id) ?? []), { id: r.id, name: r.name }]);
    return out;
  }

  async insertChannel(row: ChannelRow): Promise<void> {
    await this.conn('notification_channels').insert(sealChannel(row));
  }

  async updateChannel(id: string, patch: Partial<ChannelRow>): Promise<void> {
    await this.conn('notification_channels').where({ id }).update(sealChannel(patch));
  }

  async deleteChannel(id: string): Promise<void> {
    await this.conn('notification_channels').where({ id }).delete();
  }

  async setChannelHotels(channelId: string, hotelIds: string[]): Promise<void> {
    await this.conn('notification_channel_hotels').where({ channel_id: channelId }).delete();
    if (hotelIds.length) await this.conn('notification_channel_hotels').insert(hotelIds.map((hotel_id) => ({ channel_id: channelId, hotel_id })));
  }

  // ---- Deliveries ----

  async insertDelivery(row: DeliveryRow): Promise<void> {
    await this.conn('notification_deliveries').insert(row);
  }

  /** The latest delivery of each channel. */
  async lastDeliveries(channelIds: string[]): Promise<Map<string, DeliveryRow>> {
    const out = new Map<string, DeliveryRow>();
    if (!channelIds.length) return out;
    const latest = this.conn('notification_deliveries').whereIn('channel_id', channelIds).groupBy('channel_id').select('channel_id').max({ at: 'created_at' }).as('latest');
    const rows = (await this.conn('notification_deliveries as d')
      .join(latest, (j) => j.on('latest.channel_id', 'd.channel_id').andOn('latest.at', 'd.created_at'))
      .select('d.*')) as DeliveryRow[];
    for (const r of rows) out.set(r.channel_id, r);
    return out;
  }

  deliveries(channelIds: string[], limit: number, channelId?: string): Promise<DeliveryListRow[]> {
    const q = this.conn('notification_deliveries')
      .join('notification_channels', 'notification_channels.id', 'notification_deliveries.channel_id')
      .leftJoin('alerts', 'alerts.id', 'notification_deliveries.alert_id')
      .whereIn('notification_deliveries.channel_id', channelIds)
      .orderBy([{ column: 'notification_deliveries.created_at', order: 'desc' }, { column: 'notification_deliveries.id', order: 'desc' }])
      .limit(limit)
      .select('notification_deliveries.*', 'notification_channels.name as channel_name', 'alerts.message as alert_message');
    if (channelId) q.where('notification_deliveries.channel_id', channelId);
    return q;
  }

  async purgeDeliveries(before: string): Promise<number> {
    return this.conn('notification_deliveries').where('created_at', '<', before).delete();
  }

  // ---- Evaluation ----

  /** Offline TVs silent since before `cutoff` without an unresolved offline alert. */
  silentDevices(cutoff: string): Promise<{ id: string; hotel_id: string | null; name: string; last_seen_at: string | Date }[]> {
    return this.conn('devices')
      .where('devices.status', 'offline')
      .whereNotNull('devices.last_seen_at')
      .andWhere('devices.last_seen_at', '<', cutoff)
      .whereNotExists((s) =>
        s.select(this.conn.raw('1')).from('alerts').whereRaw('alerts.device_id = devices.id').andWhere('alerts.type', 'device_offline').whereIn('alerts.status', ACTIVE_ALERT_STATUSES),
      )
      .select('devices.id', 'devices.hotel_id', 'devices.name', 'devices.last_seen_at');
  }

  /** Assigned TVs per hotel and how many are offline. */
  async hotelCounts(): Promise<{ hotel_id: string; hotel_name: string; total: number; online: number; warning: number; offline: number }[]> {
    const rows = (await this.conn('hotels')
      .leftJoin('devices', 'devices.hotel_id', 'hotels.id')
      .groupBy('hotels.id', 'hotels.name', 'devices.status')
      .select('hotels.id as hotel_id', 'hotels.name as hotel_name', 'devices.status')
      .count({ n: 'devices.id' })) as { hotel_id: string; hotel_name: string; status: string | null; n: number | string }[];
    const out = new Map<string, { hotel_id: string; hotel_name: string; total: number; online: number; warning: number; offline: number }>();
    for (const r of rows) {
      const e = out.get(r.hotel_id) ?? { hotel_id: r.hotel_id, hotel_name: r.hotel_name, total: 0, online: 0, warning: 0, offline: 0 };
      const n = Number(r.n);
      if (r.status === 'online' || r.status === 'warning' || r.status === 'offline') e[r.status] += n;
      if (r.status) e.total += n;
      out.set(r.hotel_id, e);
    }
    return [...out.values()].sort((a, b) => a.hotel_name.localeCompare(b.hotel_name));
  }

  /** Unresolved alerts per hotel. */
  async activeAlertCounts(scope: HotelScope): Promise<Map<string, { active: number; critical: number }>> {
    const rows = (await applyHotelScope(this.conn('alerts').whereIn('status', ACTIVE_ALERT_STATUSES).whereNotNull('hotel_id'), 'hotel_id', scope)
      .groupBy('hotel_id', 'severity')
      .select('hotel_id', 'severity')
      .count({ n: '*' })) as { hotel_id: string; severity: string; n: number | string }[];
    const out = new Map<string, { active: number; critical: number }>();
    for (const r of rows) {
      const e = out.get(r.hotel_id) ?? { active: 0, critical: 0 };
      e.active += Number(r.n);
      if (r.severity === 'critical') e.critical += Number(r.n);
      out.set(r.hotel_id, e);
    }
    return out;
  }

  /** Alerts raised since `since`, plus those still unresolved, within the scope. */
  alertFacts(scope: HotelScope, since: string, hotelId?: string): Promise<AlertFactRow[]> {
    const q = applyHotelScope(this.conn('alerts'), 'hotel_id', scope)
      .where((w) => w.where('raised_at', '>=', since).orWhereIn('status', ACTIVE_ALERT_STATUSES))
      .select('type', 'severity', 'device_id', 'raised_at', 'resolved_at');
    if (hotelId) q.where('hotel_id', hotelId);
    return q;
  }

  devicesByIds(ids: string[]): Promise<{ id: string; name: string; hotel_name: string | null }[]> {
    if (!ids.length) return Promise.resolve([]);
    return this.conn('devices').leftJoin('hotels', 'hotels.id', 'devices.hotel_id').whereIn('devices.id', ids).select('devices.id', 'devices.name', 'hotels.name as hotel_name');
  }
}
