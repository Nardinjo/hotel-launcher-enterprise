import { db, type DbOrTrx } from '../database/knex.js';

export interface AppRow {
  id: string;
  package_name: string;
  label: string;
  description: string;
  category: string;
  icon_file: string | null;
  updated_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface AppListRow extends AppRow {
  updated_by_email: string | null;
}

export interface AppReleaseRow {
  id: string;
  app_id: string;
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

export interface AppReleaseListRow extends AppReleaseRow {
  uploaded_by_email: string | null;
}

export interface HotelAppRow {
  hotel_id: string;
  app_id: string;
  release_id: string | null;
  show_on_home: boolean | number;
  position: number;
}

export interface HotelAppListRow extends HotelAppRow {
  hotel_name: string;
  version_code: number | null;
}

export interface DeviceAppRow {
  device_id: string;
  package_name: string;
  version_code: number | null;
  version_name: string | null;
  state: string;
  error: string | null;
  reported_at: string | Date;
}

/** One TV of a hotel rolling out an app, with what it last reported for that app. */
export interface InstallRow {
  device_id: string;
  device_name: string;
  hotel_id: string;
  hotel_name: string;
  room_number: string | null;
  status: string;
  version_code: number | null;
  version_name: string | null;
  state: string | null;
  error: string | null;
  reported_at: string | Date | null;
  target_version_code: number | null;
}

/** An app of a hotel with its release, as TVs get it. */
export interface DeviceAppListRow extends AppRow {
  show_on_home: boolean | number;
  release_id: string | null;
  version_code: number | null;
  version_name: string | null;
  sha256: string | null;
  size_bytes: number | string | null;
}

export class AppRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  private apps() {
    return this.conn('apps as a').leftJoin('users as u', 'u.id', 'a.updated_by').select('a.*', 'u.email as updated_by_email');
  }

  async list(): Promise<AppListRow[]> {
    return (await this.apps().orderByRaw('LOWER(a.label)')) as AppListRow[];
  }

  async find(id: string): Promise<AppListRow | undefined> {
    return (await this.apps().where('a.id', id).first()) as AppListRow | undefined;
  }

  async findByPackage(packageName: string): Promise<AppRow | undefined> {
    return (await this.conn('apps').where({ package_name: packageName }).first()) as AppRow | undefined;
  }

  async insert(row: AppRow): Promise<void> {
    await this.conn('apps').insert(row);
  }

  async update(id: string, patch: Partial<AppRow>): Promise<void> {
    await this.conn('apps').where({ id }).update(patch);
  }

  async delete(id: string): Promise<void> {
    await this.conn('apps').where({ id }).delete();
  }

  async releases(appIds: string[]): Promise<AppReleaseListRow[]> {
    if (!appIds.length) return [];
    return (await this.conn('app_releases as r')
      .leftJoin('users as u', 'u.id', 'r.uploaded_by')
      .whereIn('r.app_id', appIds)
      .orderBy('r.version_code', 'desc')
      .select('r.*', 'u.email as uploaded_by_email')) as AppReleaseListRow[];
  }

  async release(appId: string, id: string): Promise<AppReleaseRow | undefined> {
    return (await this.conn('app_releases').where({ app_id: appId, id }).first()) as AppReleaseRow | undefined;
  }

  async releaseByVersion(appId: string, versionCode: number): Promise<AppReleaseRow | undefined> {
    return (await this.conn('app_releases').where({ app_id: appId, version_code: versionCode }).first()) as AppReleaseRow | undefined;
  }

  /** Any release, for TVs downloading one. */
  async releaseById(id: string): Promise<AppReleaseRow | undefined> {
    return (await this.conn('app_releases').where({ id }).first()) as AppReleaseRow | undefined;
  }

  async insertRelease(row: AppReleaseRow): Promise<void> {
    await this.conn('app_releases').insert(row);
  }

  async deleteRelease(id: string): Promise<void> {
    await this.conn('app_releases').where({ id }).delete();
  }

  /** Whether another release of any app still uses this file (releases are stored by content). */
  async fileInUse(appId: string, sha256: string): Promise<boolean> {
    return !!(await this.conn('app_releases').where({ app_id: appId, sha256 }).first());
  }

  async rollouts(appIds: string[]): Promise<HotelAppListRow[]> {
    if (!appIds.length) return [];
    return (await this.conn('hotel_apps as ha')
      .join('hotels as h', 'h.id', 'ha.hotel_id')
      .leftJoin('app_releases as r', 'r.id', 'ha.release_id')
      .whereIn('ha.app_id', appIds)
      .orderBy('h.name')
      .select('ha.*', 'h.name as hotel_name', 'r.version_code')) as HotelAppListRow[];
  }

  async releaseInUse(releaseId: string): Promise<{ hotel_id: string; hotel_name: string }[]> {
    return (await this.conn('hotel_apps as ha').join('hotels as h', 'h.id', 'ha.hotel_id').where('ha.release_id', releaseId).select('ha.hotel_id', 'h.name as hotel_name')) as { hotel_id: string; hotel_name: string }[];
  }

  async upsertRollout(row: HotelAppRow): Promise<void> {
    await this.conn('hotel_apps').insert(row).onConflict(['hotel_id', 'app_id']).merge(['release_id', 'show_on_home']);
  }

  async removeRollouts(appId: string, hotelIds: string[]): Promise<void> {
    if (hotelIds.length) await this.conn('hotel_apps').where({ app_id: appId }).whereIn('hotel_id', hotelIds).delete();
  }

  async nextPosition(hotelId: string): Promise<number> {
    const row = (await this.conn('hotel_apps').where({ hotel_id: hotelId }).max({ p: 'position' }).first()) as { p: number | null } | undefined;
    return (row?.p ?? -1) + 1;
  }

  async hotelApps(hotelId: string): Promise<DeviceAppListRow[]> {
    return (await this.conn('hotel_apps as ha')
      .join('apps as a', 'a.id', 'ha.app_id')
      .leftJoin('app_releases as r', 'r.id', 'ha.release_id')
      .where('ha.hotel_id', hotelId)
      .orderBy(['ha.position', 'a.label'])
      .select('a.*', 'ha.show_on_home', 'ha.release_id', 'r.version_code', 'r.version_name', 'r.sha256', 'r.size_bytes')) as DeviceAppListRow[];
  }

  async setPositions(hotelId: string, appIds: string[]): Promise<void> {
    for (const [position, appId] of appIds.entries()) await this.conn('hotel_apps').where({ hotel_id: hotelId, app_id: appId }).update({ position });
  }

  /** TVs of the given hotels with what they reported for the package. */
  async installs(appId: string, packageName: string, hotelIds: string[]): Promise<InstallRow[]> {
    if (!hotelIds.length) return [];
    return (await this.conn('devices as d')
      .join('hotels as h', 'h.id', 'd.hotel_id')
      .join('hotel_apps as ha', (j) => j.on('ha.hotel_id', '=', 'd.hotel_id').andOn('ha.app_id', '=', this.conn.raw('?', [appId])))
      .leftJoin('app_releases as r', 'r.id', 'ha.release_id')
      .leftJoin('rooms as rm', 'rm.id', 'd.room_id')
      .leftJoin('device_apps as da', (j) => j.on('da.device_id', '=', 'd.id').andOn('da.package_name', '=', this.conn.raw('?', [packageName])))
      .whereIn('d.hotel_id', hotelIds)
      .orderBy(['h.name', 'd.name'])
      .select(
        'd.id as device_id', 'd.name as device_name', 'd.hotel_id', 'h.name as hotel_name', 'rm.number as room_number', 'd.status',
        'da.version_code', 'da.version_name', 'da.state', 'da.error', 'da.reported_at', 'r.version_code as target_version_code',
      )) as InstallRow[];
  }

  async saveDeviceApps(deviceId: string, rows: DeviceAppRow[]): Promise<void> {
    await this.conn('device_apps').where({ device_id: deviceId }).delete();
    for (let i = 0; i < rows.length; i += 200) await this.conn('device_apps').insert(rows.slice(i, i + 200));
  }
}
