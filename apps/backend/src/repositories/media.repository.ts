import type { Knex } from 'knex';
import { db, type DbOrTrx } from '../database/knex.js';
import { applyHotelScope, type HotelScope } from '../services/hotel-scope.js';

export interface MediaAssetRow {
  id: string;
  name: string;
  kind: string;
  mime_type: string;
  file: string;
  thumbnail_file: string | null;
  width: number | null;
  height: number | null;
  duration_seconds: number | string | null;
  size_bytes: number | string;
  sha256: string;
  uploaded_by: string | null;
  created_at: string | Date;
}

export interface MediaAssetListRow extends MediaAssetRow {
  uploaded_by_email: string | null;
  playlist_count: number | string;
}

export interface PlaylistRow {
  id: string;
  name: string;
  updated_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface PlaylistListRow extends PlaylistRow {
  updated_by_email: string | null;
}

export interface PlaylistItemRow {
  playlist_id: string;
  position: number;
  asset_id: string;
  duration_seconds: number;
}

export interface MediaScheduleRow {
  id: string;
  name: string;
  hotel_id: string;
  playlist_id: string;
  placement: string;
  tags: string;
  start_date: string | null;
  end_date: string | null;
  days_of_week: string;
  start_time: string;
  end_time: string;
  idle_minutes: number;
  priority: number;
  enabled: boolean | number;
  updated_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface MediaScheduleListRow extends MediaScheduleRow {
  hotel_name: string;
  hotel_timezone: string;
  playlist_name: string;
  updated_by_email: string | null;
}

export class MediaRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  withTransaction(trx: Knex.Transaction): MediaRepository {
    return new MediaRepository(trx);
  }

  // ---- Assets ----

  private assets() {
    return this.conn('media_assets as a')
      .leftJoin('users as u', 'u.id', 'a.uploaded_by')
      .select('a.*', 'u.email as uploaded_by_email', this.conn.raw('(SELECT COUNT(DISTINCT pi.playlist_id) FROM playlist_items pi WHERE pi.asset_id = a.id) as playlist_count'));
  }

  async listAssets(filter: { kind?: string; search?: string }): Promise<MediaAssetListRow[]> {
    const q = this.assets().orderBy('a.created_at', 'desc');
    if (filter.kind) q.where('a.kind', filter.kind);
    if (filter.search) q.whereRaw('LOWER(a.name) LIKE ?', [`%${filter.search.toLowerCase()}%`]);
    return (await q) as MediaAssetListRow[];
  }

  async findAsset(id: string): Promise<MediaAssetListRow | undefined> {
    return (await this.assets().where('a.id', id).first()) as MediaAssetListRow | undefined;
  }

  async assetsByIds(ids: string[]): Promise<MediaAssetListRow[]> {
    if (!ids.length) return [];
    return (await this.assets().whereIn('a.id', ids)) as MediaAssetListRow[];
  }

  async insertAsset(row: MediaAssetRow): Promise<void> {
    await this.conn('media_assets').insert(row);
  }

  async renameAsset(id: string, name: string): Promise<void> {
    await this.conn('media_assets').where({ id }).update({ name });
  }

  async deleteAsset(id: string): Promise<void> {
    await this.conn('media_assets').where({ id }).delete();
  }

  /** Whether another asset still stores this file (identical uploads share files). */
  async fileInUse(file: string): Promise<boolean> {
    return !!(await this.conn('media_assets').where({ file }).orWhere({ thumbnail_file: file }).first('id'));
  }

  async playlistNamesUsing(assetId: string): Promise<string[]> {
    const rows = (await this.conn('playlists as p').join('playlist_items as pi', 'pi.playlist_id', 'p.id').where('pi.asset_id', assetId).distinct('p.name').orderBy('p.name')) as { name: string }[];
    return rows.map((r) => r.name);
  }

  // ---- Playlists ----

  async listPlaylists(): Promise<PlaylistListRow[]> {
    return (await this.conn('playlists as p').leftJoin('users as u', 'u.id', 'p.updated_by').orderBy('p.name').select('p.*', 'u.email as updated_by_email')) as PlaylistListRow[];
  }

  async findPlaylist(id: string): Promise<PlaylistListRow | undefined> {
    return (await this.conn('playlists as p').leftJoin('users as u', 'u.id', 'p.updated_by').where('p.id', id).first('p.*', 'u.email as updated_by_email')) as PlaylistListRow | undefined;
  }

  async items(playlistIds: string[]): Promise<PlaylistItemRow[]> {
    if (!playlistIds.length) return [];
    return (await this.conn('playlist_items').whereIn('playlist_id', playlistIds).orderBy(['playlist_id', 'position'])) as PlaylistItemRow[];
  }

  async insertPlaylist(row: PlaylistRow): Promise<void> {
    await this.conn('playlists').insert(row);
  }

  async updatePlaylist(id: string, patch: Partial<PlaylistRow>): Promise<void> {
    await this.conn('playlists').where({ id }).update(patch);
  }

  async replaceItems(playlistId: string, items: { assetId: string; durationSeconds: number }[]): Promise<void> {
    await this.conn('playlist_items').where({ playlist_id: playlistId }).delete();
    if (items.length) {
      await this.conn('playlist_items').insert(items.map((i, position) => ({ playlist_id: playlistId, position, asset_id: i.assetId, duration_seconds: i.durationSeconds })));
    }
  }

  async deletePlaylist(id: string): Promise<void> {
    await this.conn('playlists').where({ id }).delete();
  }

  /** Schedules per playlist, counting only hotels in scope. */
  async scheduleCounts(scope: HotelScope): Promise<Map<string, number>> {
    const q = this.conn('media_schedules as s').groupBy('s.playlist_id').select('s.playlist_id').count({ n: '*' });
    applyHotelScope(q, 's.hotel_id', scope);
    const rows = (await q) as { playlist_id: string; n: number | string }[];
    return new Map(rows.map((r) => [r.playlist_id, Number(r.n)]));
  }

  /** Hotels whose schedules play a playlist. */
  async hotelsPlaying(playlistId: string): Promise<{ id: string; name: string }[]> {
    return (await this.conn('media_schedules as s').join('hotels as h', 'h.id', 's.hotel_id').where('s.playlist_id', playlistId).distinct('h.id', 'h.name').orderBy('h.name')) as { id: string; name: string }[];
  }

  // ---- Schedules ----

  private schedules() {
    return this.conn('media_schedules as s')
      .join('hotels as h', 'h.id', 's.hotel_id')
      .join('playlists as p', 'p.id', 's.playlist_id')
      .leftJoin('users as u', 'u.id', 's.updated_by')
      .select('s.*', 'h.name as hotel_name', 'h.timezone as hotel_timezone', 'p.name as playlist_name', 'u.email as updated_by_email');
  }

  async listSchedules(scope: HotelScope, filter: { hotelId?: string; playlistId?: string }): Promise<MediaScheduleListRow[]> {
    const q = this.schedules().orderBy([{ column: 'h.name' }, { column: 's.priority', order: 'desc' }, { column: 's.name' }]);
    applyHotelScope(q, 's.hotel_id', scope);
    if (filter.hotelId) q.where('s.hotel_id', filter.hotelId);
    if (filter.playlistId) q.where('s.playlist_id', filter.playlistId);
    return (await q) as MediaScheduleListRow[];
  }

  async findSchedule(id: string): Promise<MediaScheduleListRow | undefined> {
    return (await this.schedules().where('s.id', id).first()) as MediaScheduleListRow | undefined;
  }

  /** Enabled schedules of a hotel that have not ended before `today` (hotel-local). */
  async currentForHotel(hotelId: string, today: string): Promise<MediaScheduleRow[]> {
    return (await this.conn('media_schedules')
      .where({ hotel_id: hotelId })
      .andWhere((q) => q.where('enabled', true))
      .andWhere((q) => q.whereNull('end_date').orWhere('end_date', '>=', today))
      .orderBy('id')) as MediaScheduleRow[];
  }

  async insertSchedule(row: MediaScheduleRow): Promise<void> {
    await this.conn('media_schedules').insert(row);
  }

  async updateSchedule(id: string, patch: Partial<MediaScheduleRow>): Promise<void> {
    await this.conn('media_schedules').where({ id }).update(patch);
  }

  async deleteSchedule(id: string): Promise<void> {
    await this.conn('media_schedules').where({ id }).delete();
  }

  /** TVs of a hotel, with their tags, for counting who a schedule reaches. */
  async hotelDeviceTags(hotelIds: string[]): Promise<Map<string, string[][]>> {
    const out = new Map<string, string[][]>();
    if (!hotelIds.length) return out;
    const devices = (await this.conn('devices').whereIn('hotel_id', hotelIds).select('id', 'hotel_id')) as { id: string; hotel_id: string }[];
    const tags = devices.length ? ((await this.conn('device_tags').whereIn('device_id', devices.map((d) => d.id)).select('device_id', 'tag')) as { device_id: string; tag: string }[]) : [];
    const byDevice = new Map<string, string[]>();
    for (const t of tags) byDevice.set(t.device_id, [...(byDevice.get(t.device_id) ?? []), t.tag]);
    for (const d of devices) out.set(d.hotel_id, [...(out.get(d.hotel_id) ?? []), byDevice.get(d.id) ?? []]);
    return out;
  }
}
