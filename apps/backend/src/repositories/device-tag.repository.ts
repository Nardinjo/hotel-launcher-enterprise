import { db, type DbOrTrx } from '../database/knex.js';

export class DeviceTagRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  async forDevices(deviceIds: string[]): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (!deviceIds.length) return map;
    const rows = (await this.conn('device_tags').whereIn('device_id', deviceIds).orderBy('tag').select('device_id', 'tag')) as { device_id: string; tag: string }[];
    for (const r of rows) map.set(r.device_id, [...(map.get(r.device_id) ?? []), r.tag]);
    return map;
  }

  async set(deviceId: string, tags: string[]): Promise<void> {
    await this.conn('device_tags').where({ device_id: deviceId }).delete();
    if (tags.length) await this.conn('device_tags').insert(tags.map((tag) => ({ device_id: deviceId, tag })));
  }

  async add(deviceIds: string[], tags: string[]): Promise<void> {
    if (!deviceIds.length || !tags.length) return;
    const rows = deviceIds.flatMap((device_id) => tags.map((tag) => ({ device_id, tag })));
    for (let i = 0; i < rows.length; i += 500) await this.conn('device_tags').insert(rows.slice(i, i + 500)).onConflict(['device_id', 'tag']).ignore();
  }

  async remove(deviceIds: string[], tags: string[]): Promise<number> {
    if (!deviceIds.length || !tags.length) return 0;
    return this.conn('device_tags').whereIn('device_id', deviceIds).whereIn('tag', tags).delete();
  }

  /** Devices that would exceed the tag limit after adding these tags. */
  async countsAfterAdd(deviceIds: string[], tags: string[]): Promise<Map<string, number>> {
    const current = await this.forDevices(deviceIds);
    return new Map(deviceIds.map((id) => [id, new Set([...(current.get(id) ?? []), ...tags]).size]));
  }
}
