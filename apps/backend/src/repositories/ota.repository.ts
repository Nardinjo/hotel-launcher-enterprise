import { db, type DbOrTrx } from '../database/knex.js';
import { applyHotelScope, type HotelScope } from '../services/hotel-scope.js';

export interface LauncherBuildRow {
  id: string;
  version_code: number;
  version_name: string;
  min_sdk: number | null;
  target_sdk: number | null;
  size_bytes: number | string;
  sha256: string;
  notes: string;
  uploaded_by: string | null;
  uploaded_at: string | Date;
}

export interface LauncherBuildListRow extends LauncherBuildRow {
  uploaded_by_email: string | null;
  campaign_count: number | string;
}

export interface OtaCampaignRow {
  id: string;
  name: string;
  build_id: string;
  status: string;
  tags: string;
  rollout_percent: number;
  window_start: string;
  window_end: string;
  pause_after_failures: number;
  /** Set when the campaign installs a build on this one TV only. */
  device_id: string | null;
  created_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
  started_at: string | Date | null;
  completed_at: string | Date | null;
}

export interface OtaCampaignListRow extends OtaCampaignRow {
  created_by_email: string | null;
  device_name: string | null;
  build_version_code: number;
  build_version_name: string;
  build_sha256: string;
  build_size_bytes: number | string;
}

/** A TV of a campaign's hotels, with what it last reported for the campaign. */
export interface OtaDeviceRow {
  device_id: string;
  device_name: string;
  hotel_id: string;
  hotel_name: string;
  room_number: string | null;
  status: string;
  launcher_version: string;
  launcher_version_code: number | null;
  state: string | null;
  error: string | null;
  state_updated_at: string | Date | null;
}

export interface OtaDeviceStateRow {
  campaign_id: string;
  device_id: string;
  state: string;
  error: string | null;
  updated_at: string;
}

export class OtaRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  async builds(): Promise<LauncherBuildListRow[]> {
    return (await this.conn('launcher_builds as b')
      .leftJoin('users as u', 'u.id', 'b.uploaded_by')
      .orderBy('b.version_code', 'desc')
      .select('b.*', 'u.email as uploaded_by_email', this.conn.raw('(SELECT COUNT(*) FROM ota_campaigns c WHERE c.build_id = b.id) as campaign_count'))) as LauncherBuildListRow[];
  }

  async build(id: string): Promise<LauncherBuildRow | undefined> {
    return (await this.conn('launcher_builds').where({ id }).first()) as LauncherBuildRow | undefined;
  }

  async buildByVersion(versionCode: number): Promise<LauncherBuildRow | undefined> {
    return (await this.conn('launcher_builds').where({ version_code: versionCode }).first()) as LauncherBuildRow | undefined;
  }

  async insertBuild(row: LauncherBuildRow): Promise<void> {
    await this.conn('launcher_builds').insert(row);
  }

  async updateBuild(id: string, patch: Partial<LauncherBuildRow>): Promise<void> {
    await this.conn('launcher_builds').where({ id }).update(patch);
  }

  async deleteBuild(id: string): Promise<void> {
    await this.conn('launcher_builds').where({ id }).delete();
  }

  async campaignsUsing(buildId: string): Promise<number> {
    const row = (await this.conn('ota_campaigns').where({ build_id: buildId }).count({ n: '*' }).first()) as { n: number | string } | undefined;
    return Number(row?.n ?? 0);
  }

  /** How many TVs within the scope run each launcher version code. */
  async deviceCountsByVersion(scope: HotelScope): Promise<Map<number, number>> {
    const rows = (await applyHotelScope(this.conn('devices'), 'devices.hotel_id', scope)
      .whereNotNull('launcher_version_code')
      .groupBy('launcher_version_code')
      .select('launcher_version_code as code')
      .count({ n: '*' })) as { code: number | string; n: number | string }[];
    return new Map(rows.map((r) => [Number(r.code), Number(r.n)]));
  }

  private campaigns() {
    return this.conn('ota_campaigns as c')
      .join('launcher_builds as b', 'b.id', 'c.build_id')
      .leftJoin('users as u', 'u.id', 'c.created_by')
      .leftJoin('devices as d', 'd.id', 'c.device_id')
      .select(
        'c.*',
        'u.email as created_by_email',
        'd.name as device_name',
        'b.version_code as build_version_code',
        'b.version_name as build_version_name',
        'b.sha256 as build_sha256',
        'b.size_bytes as build_size_bytes',
      );
  }

  async listCampaigns(): Promise<OtaCampaignListRow[]> {
    return (await this.campaigns().orderBy('c.created_at', 'desc')) as OtaCampaignListRow[];
  }

  async campaign(id: string): Promise<OtaCampaignListRow | undefined> {
    return (await this.campaigns().where('c.id', id).first()) as OtaCampaignListRow | undefined;
  }

  /** Running campaigns that include the hotel, newest build first. */
  async runningForHotel(hotelId: string): Promise<OtaCampaignListRow[]> {
    return (await this.campaigns()
      .where('c.status', 'running')
      .whereExists((q) => q.select(this.conn.raw('1')).from('ota_campaign_hotels as ch').whereRaw('ch.campaign_id = c.id').andWhere('ch.hotel_id', hotelId))
      .orderBy('b.version_code', 'desc')) as OtaCampaignListRow[];
  }

  async insertCampaign(row: OtaCampaignRow): Promise<void> {
    await this.conn('ota_campaigns').insert(row);
  }

  async updateCampaign(id: string, patch: Partial<OtaCampaignRow>): Promise<void> {
    await this.conn('ota_campaigns').where({ id }).update(patch);
  }

  /** Changes the status only if it is still `from`, so two staff acting at once cannot both win. */
  async transition(id: string, from: string[], patch: Partial<OtaCampaignRow>): Promise<boolean> {
    return (await this.conn('ota_campaigns').where({ id }).whereIn('status', from).update(patch)) > 0;
  }

  /** Ends the TV's earlier one-TV campaigns that have not finished; returns how many. */
  async cancelForDevice(deviceId: string, now: string): Promise<number> {
    return this.conn('ota_campaigns').where({ device_id: deviceId }).whereIn('status', ['draft', 'running', 'paused']).update({ status: 'cancelled', updated_at: now });
  }

  async deleteCampaign(id: string): Promise<void> {
    await this.conn('ota_campaigns').where({ id }).delete();
  }

  async campaignHotels(ids: string[]): Promise<Map<string, { id: string; name: string }[]>> {
    const out = new Map<string, { id: string; name: string }[]>();
    if (!ids.length) return out;
    const rows = (await this.conn('ota_campaign_hotels as ch')
      .join('hotels as h', 'h.id', 'ch.hotel_id')
      .whereIn('ch.campaign_id', ids)
      .orderBy('h.name')
      .select('ch.campaign_id', 'h.id', 'h.name')) as { campaign_id: string; id: string; name: string }[];
    for (const r of rows) out.set(r.campaign_id, [...(out.get(r.campaign_id) ?? []), { id: r.id, name: r.name }]);
    return out;
  }

  async setCampaignHotels(id: string, hotelIds: string[]): Promise<void> {
    await this.conn('ota_campaign_hotels').where({ campaign_id: id }).delete();
    if (hotelIds.length) await this.conn('ota_campaign_hotels').insert(hotelIds.map((hotel_id) => ({ campaign_id: id, hotel_id })));
  }

  /** TVs of the hotels with their tags and what they reported for the campaign. */
  async devices(campaignId: string, hotelIds: string[]): Promise<{ rows: OtaDeviceRow[]; tags: Map<string, string[]> }> {
    if (!hotelIds.length) return { rows: [], tags: new Map() };
    const rows = (await this.conn('devices as d')
      .join('hotels as h', 'h.id', 'd.hotel_id')
      .leftJoin('rooms as rm', 'rm.id', 'd.room_id')
      .leftJoin('ota_device_states as s', (j) => j.on('s.device_id', '=', 'd.id').andOn('s.campaign_id', '=', this.conn.raw('?', [campaignId])))
      .whereIn('d.hotel_id', hotelIds)
      .orderBy(['h.name', 'd.name'])
      .select(
        'd.id as device_id',
        'd.name as device_name',
        'd.hotel_id',
        'h.name as hotel_name',
        'rm.number as room_number',
        'd.status',
        'd.launcher_version',
        'd.launcher_version_code',
        's.state',
        's.error',
        's.updated_at as state_updated_at',
      )) as OtaDeviceRow[];
    const tags = new Map<string, string[]>();
    const ids = rows.map((r) => r.device_id);
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = (await this.conn('device_tags').whereIn('device_id', ids.slice(i, i + 500)).select('device_id', 'tag')) as { device_id: string; tag: string }[];
      for (const t of chunk) tags.set(t.device_id, [...(tags.get(t.device_id) ?? []), t.tag]);
    }
    return { rows, tags };
  }

  async deviceTags(deviceId: string): Promise<string[]> {
    return ((await this.conn('device_tags').where({ device_id: deviceId }).select('tag')) as { tag: string }[]).map((r) => r.tag);
  }

  async saveState(row: OtaDeviceStateRow): Promise<void> {
    await this.conn('ota_device_states').insert(row).onConflict(['campaign_id', 'device_id']).merge(['state', 'error', 'updated_at']);
  }
}
