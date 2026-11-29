import { db, type DbOrTrx } from '../database/knex.js';
import type { DeviceEventType } from '@hle/shared';

export interface MetricSampleRow {
  id?: number | string;
  device_id: string;
  taken_at: string | Date;
  cpu_percent: number | null;
  memory_used_percent: number | null;
  storage_used_percent: number | null;
  temperature_c: number | null;
  wifi_rssi: number | null;
}

export interface DeviceEventRow {
  id: number | string;
  device_id: string;
  type: DeviceEventType;
  occurred_at: string | Date;
  details: unknown;
}

/** Health samples and connection events per TV. */
export class DeviceHistoryRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  /** Stores the sample unless the device already has one for this time slot. */
  async addSample(row: MetricSampleRow): Promise<void> {
    await this.conn('device_metric_samples').insert(row).onConflict(['device_id', 'taken_at']).ignore();
  }

  samples(deviceId: string, fromIso: string): Promise<MetricSampleRow[]> {
    return this.conn<MetricSampleRow>('device_metric_samples').where('device_id', deviceId).andWhere('taken_at', '>=', fromIso).orderBy('taken_at', 'asc');
  }

  async addEvent(deviceId: string, type: DeviceEventType, occurredAt: string, details: Record<string, unknown> | null = null): Promise<void> {
    await this.conn('device_events').insert({ device_id: deviceId, type, occurred_at: occurredAt, details: details === null ? null : JSON.stringify(details) });
  }

  /** Events at or after the cutoff, newest first. */
  eventsSince(deviceId: string, fromIso: string, limit: number): Promise<DeviceEventRow[]> {
    return this.conn<DeviceEventRow>('device_events').where('device_id', deviceId).andWhere('occurred_at', '>=', fromIso).orderBy([{ column: 'occurred_at', order: 'desc' }, { column: 'id', order: 'desc' }]).limit(limit);
  }

  /** All connection-state events in the window, oldest first, for availability. */
  connectionEvents(deviceId: string, fromIso: string): Promise<Pick<DeviceEventRow, 'type' | 'occurred_at'>[]> {
    return this.conn('device_events')
      .where('device_id', deviceId)
      .andWhere('occurred_at', '>=', fromIso)
      .whereIn('type', ['online', 'offline', 'registered', 're_enrolled'])
      .orderBy([{ column: 'occurred_at', order: 'asc' }, { column: 'id', order: 'asc' }])
      .select('type', 'occurred_at');
  }

  /** The last connection-state event before the window, which tells the state at its start. */
  lastConnectionEventBefore(deviceId: string, beforeIso: string): Promise<Pick<DeviceEventRow, 'type' | 'occurred_at'> | undefined> {
    return this.conn('device_events')
      .where('device_id', deviceId)
      .andWhere('occurred_at', '<', beforeIso)
      .whereIn('type', ['online', 'offline', 'registered', 're_enrolled'])
      .orderBy([{ column: 'occurred_at', order: 'desc' }, { column: 'id', order: 'desc' }])
      .first('type', 'occurred_at');
  }

  async purge(sampleCutoffIso: string, eventCutoffIso: string): Promise<{ samples: number; events: number }> {
    const samples = await this.conn('device_metric_samples').where('taken_at', '<', sampleCutoffIso).delete();
    const events = await this.conn('device_events').where('occurred_at', '<', eventCutoffIso).delete();
    return { samples, events };
  }
}
