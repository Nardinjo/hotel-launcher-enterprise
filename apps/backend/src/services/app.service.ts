import { randomUUID } from 'node:crypto';
import {
  type ApkUploadResult,
  type AppCategory,
  type AppInstallState,
  type AppRelease,
  type CreateAppRequest,
  type DeviceApp,
  type DeviceAppInstall,
  type DeviceAppReport,
  type HotelAppInput,
  type InstallSummary,
  type ManagedApp,
  type UpdateAppRequest,
} from '@hle/shared';
import { db } from '../database/knex.js';
import { eventBus } from '../realtime/event-bus.js';
import {
  AppRepository,
  type AppListRow,
  type AppReleaseListRow,
  type AppRow,
  type HotelAppListRow,
  type InstallRow,
} from '../repositories/app.repository.js';
import { DeviceRepository } from '../repositories/device.repository.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { ApkError, readApk } from '../utils/apk.js';
import { isUniqueViolation } from '../utils/db-errors.js';
import { Errors } from '../utils/errors.js';
import { nowIso, toIso, toIsoRequired } from '../utils/time.js';
import { appStorage } from './app-storage.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, canAccessHotel, type HotelScope } from './hotel-scope.js';
import { mediaService } from './media.service.js';
import type { Actor } from './user.service.js';

const appIconUrl = (row: Pick<AppRow, 'id' | 'icon_file'>) => (row.icon_file ? `/media/apps/${row.id}/${row.icon_file}` : null);
export const releaseDownloadPath = (releaseId: string) => `/api/v1/device/apps/releases/${releaseId}/apk`;

const toRelease = (r: AppReleaseListRow): AppRelease => ({
  id: r.id,
  appId: r.app_id,
  versionCode: Number(r.version_code),
  versionName: r.version_name,
  minSdk: r.min_sdk === null ? null : Number(r.min_sdk),
  targetSdk: r.target_sdk === null ? null : Number(r.target_sdk),
  sizeBytes: Number(r.size_bytes),
  sha256: r.sha256,
  notes: r.notes,
  uploadedBy: r.uploaded_by_email,
  uploadedAt: toIsoRequired(r.uploaded_at),
});

/** Where a TV stands for an app, from its last report and the version its hotel rolls out. */
export function installState(row: Pick<InstallRow, 'version_code' | 'state' | 'target_version_code'>): AppInstallState {
  const installed = row.version_code === null ? null : Number(row.version_code);
  const target = row.target_version_code === null ? null : Number(row.target_version_code);
  if (target === null) return installed === null ? 'not_installed' : 'installed';
  if (installed === target) return 'installed';
  if (!row.state || row.state === 'installed' || row.state === 'not_installed') return 'pending';
  return row.state as AppInstallState;
}

function summarise(rows: InstallRow[]): InstallSummary {
  const out: InstallSummary = { devices: rows.length, upToDate: 0, pending: 0, failed: 0 };
  for (const r of rows) {
    const state = installState(r);
    if (state === 'installed') out.upToDate++;
    else if (state === 'failed' || state === 'needs_device_owner') out.failed++;
    else if (state !== 'not_installed') out.pending++;
  }
  return out;
}

export class AppService {
  constructor(private readonly apps = new AppRepository()) {}

  private async toApps(rows: AppListRow[], scope: HotelScope): Promise<ManagedApp[]> {
    const ids = rows.map((r) => r.id);
    const [releases, rollouts] = await Promise.all([this.apps.releases(ids), this.apps.rollouts(ids)]);
    const out: ManagedApp[] = [];
    for (const r of rows) {
      const hotels = rollouts.filter((h) => h.app_id === r.id && canAccessHotel(scope, h.hotel_id));
      const installs = await this.apps.installs(r.id, r.package_name, hotels.map((h) => h.hotel_id));
      out.push({
        id: r.id,
        packageName: r.package_name,
        label: r.label,
        description: r.description,
        category: r.category as AppCategory,
        iconUrl: appIconUrl(r),
        releases: releases.filter((x) => x.app_id === r.id).map(toRelease),
        hotels: hotels.map((h: HotelAppListRow) => ({
          hotelId: h.hotel_id,
          hotelName: h.hotel_name,
          releaseId: h.release_id,
          versionCode: h.version_code === null ? null : Number(h.version_code),
          showOnHome: !!h.show_on_home,
        })),
        installs: summarise(installs),
        updatedBy: r.updated_by_email,
        createdAt: toIsoRequired(r.created_at),
        updatedAt: toIsoRequired(r.updated_at),
      });
    }
    return out;
  }

  async list(scope: HotelScope): Promise<ManagedApp[]> {
    return this.toApps(await this.apps.list(), scope);
  }

  async get(scope: HotelScope, id: string): Promise<ManagedApp> {
    const row = await this.apps.find(id);
    if (!row) throw Errors.notFound('App');
    return (await this.toApps([row], scope))[0]!;
  }

  /**
   * Apps are shared by hotels; staff limited to some hotels cannot change one that hotels outside
   * their access roll out. Returns the hotels rolling the app out.
   */
  private async editable(actor: Actor, id: string): Promise<{ row: AppListRow; hotelIds: string[] }> {
    const row = await this.apps.find(id);
    if (!row) throw Errors.notFound('App');
    const hotelIds = (await this.apps.rollouts([id])).map((h) => h.hotel_id);
    if (hotelIds.some((h) => !canAccessHotel(actor.hotelScope, h))) throw Errors.forbidden('Hotels outside your access use this app, so you cannot change it');
    return { row, hotelIds };
  }

  private notify(hotelIds: string[]): void {
    for (const hotelId of new Set(hotelIds)) eventBus.emit('device.config_changed', { hotelId });
  }

  /** Adds an app that comes preinstalled on the TVs (or from the Play Store), to show it on the home screen. */
  async create(actor: Actor, input: CreateAppRequest): Promise<ManagedApp> {
    if (await this.apps.findByPackage(input.packageName)) throw Errors.conflict('This app is already in the catalog');
    const id = randomUUID();
    const now = nowIso();
    try {
      await db.transaction(async (trx) => {
        await new AppRepository(trx).insert({
          id, package_name: input.packageName, label: input.label, description: input.description ?? '', category: input.category ?? 'other',
          icon_file: null, updated_by: actor.ctx.actorId, created_at: now, updated_at: now,
        });
        await auditService.record(actor.ctx, { action: 'app.create', entityType: 'app', entityId: id, metadata: { packageName: input.packageName, label: input.label } }, trx);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('This app is already in the catalog');
      throw err;
    }
    return this.get(actor.hotelScope, id);
  }

  /**
   * Adds an uploaded APK as a release, creating the app when its package is new. Hotels keep their
   * current release until they are moved to the new one.
   */
  async uploadApk(actor: Actor, tmpFile: string, notes: string): Promise<ApkUploadResult> {
    try {
      let info;
      try {
        info = await readApk(tmpFile);
      } catch (err) {
        if (err instanceof ApkError) throw Errors.validation([{ path: 'apk', message: err.message }]);
        throw Errors.validation([{ path: 'apk', message: 'The file could not be read as an Android app' }]);
      }
      const { sha256, size } = await appStorage.sha256(tmpFile);
      const existing = await this.apps.findByPackage(info.packageName);
      if (existing) {
        await this.editable(actor, existing.id);
        const same = await this.apps.releaseByVersion(existing.id, info.versionCode);
        if (same) throw Errors.conflict(`Version ${info.versionName || info.versionCode} (code ${info.versionCode}) of ${existing.label} is already uploaded`);
      }
      const appId = existing?.id ?? randomUUID();
      const releaseId = randomUUID();
      const now = nowIso();
      await appStorage.keep(tmpFile, appId, sha256);
      try {
        await db.transaction(async (trx) => {
          const repo = new AppRepository(trx);
          if (!existing) {
            await repo.insert({
              id: appId, package_name: info.packageName, label: info.label ?? info.packageName, description: '', category: 'other',
              icon_file: null, updated_by: actor.ctx.actorId, created_at: now, updated_at: now,
            });
            await auditService.record(actor.ctx, { action: 'app.create', entityType: 'app', entityId: appId, metadata: { packageName: info.packageName, label: info.label } }, trx);
          } else {
            await repo.update(appId, { updated_by: actor.ctx.actorId, updated_at: now });
          }
          await repo.insertRelease({
            id: releaseId, app_id: appId, version_code: info.versionCode, version_name: info.versionName, min_sdk: info.minSdk, target_sdk: info.targetSdk,
            size_bytes: size, sha256, notes, uploaded_by: actor.ctx.actorId, uploaded_at: now,
          });
          await auditService.record(
            actor.ctx,
            { action: 'app.release_upload', entityType: 'app', entityId: appId, metadata: { releaseId, versionCode: info.versionCode, versionName: info.versionName, sha256, sizeBytes: size } },
            trx,
          );
        });
      } catch (err) {
        if (!existing) await appStorage.removeApp(appId);
        else if (!(await this.apps.fileInUse(appId, sha256))) await appStorage.removeRelease(appId, sha256);
        if (isUniqueViolation(err)) throw Errors.conflict('This app or version was uploaded at the same moment by someone else');
        throw err;
      }
      const app = await this.get(actor.hotelScope, appId);
      return { app, release: app.releases.find((r) => r.id === releaseId)!, createdApp: !existing };
    } finally {
      await appStorage.discard(tmpFile);
    }
  }

  async update(actor: Actor, id: string, input: UpdateAppRequest): Promise<ManagedApp> {
    const { row, hotelIds } = await this.editable(actor, id);
    const patch: Partial<AppRow> = {};
    if (input.label !== undefined && input.label !== row.label) patch.label = input.label;
    if (input.description !== undefined && input.description !== row.description) patch.description = input.description;
    if (input.category !== undefined && input.category !== row.category) patch.category = input.category;
    const changes = Object.keys(patch);
    if (!changes.length) return this.get(actor.hotelScope, id);
    await db.transaction(async (trx) => {
      await new AppRepository(trx).update(id, { ...patch, updated_by: actor.ctx.actorId, updated_at: nowIso() });
      await auditService.record(actor.ctx, { action: 'app.update', entityType: 'app', entityId: id, metadata: { changes } }, trx);
    });
    if (patch.label) this.notify(hotelIds);
    return this.get(actor.hotelScope, id);
  }

  async setIcon(actor: Actor, id: string, file: Buffer): Promise<ManagedApp> {
    const { row, hotelIds } = await this.editable(actor, id);
    const name = await mediaService.saveAppIcon(id, file);
    if (name === row.icon_file) return this.get(actor.hotelScope, id);
    await db.transaction(async (trx) => {
      await new AppRepository(trx).update(id, { icon_file: name, updated_by: actor.ctx.actorId, updated_at: nowIso() });
      await auditService.record(actor.ctx, { action: 'app.icon_update', entityType: 'app', entityId: id, metadata: { file: name } }, trx);
    });
    await mediaService.removeAppFile(id, row.icon_file);
    this.notify(hotelIds);
    return this.get(actor.hotelScope, id);
  }

  async delete(actor: Actor, id: string): Promise<void> {
    const { row, hotelIds } = await this.editable(actor, id);
    if (hotelIds.length) throw Errors.conflict(`${hotelIds.length} ${hotelIds.length === 1 ? 'hotel uses' : 'hotels use'} this app. Remove it from them first.`);
    await db.transaction(async (trx) => {
      await new AppRepository(trx).delete(id);
      await auditService.record(actor.ctx, { action: 'app.delete', entityType: 'app', entityId: id, metadata: { packageName: row.package_name, label: row.label } }, trx);
    });
    await appStorage.removeApp(id);
    await mediaService.removeAppDir(id);
  }

  async deleteRelease(actor: Actor, appId: string, releaseId: string): Promise<ManagedApp> {
    await this.editable(actor, appId);
    const release = await this.apps.release(appId, releaseId);
    if (!release) throw Errors.notFound('Release');
    const users = await this.apps.releaseInUse(releaseId);
    if (users.length) throw Errors.conflict(`${users.map((u) => u.hotel_name).join(', ')} ${users.length === 1 ? 'installs' : 'install'} this version. Move ${users.length === 1 ? 'it' : 'them'} to another version first.`);
    await db.transaction(async (trx) => {
      await new AppRepository(trx).deleteRelease(releaseId);
      await auditService.record(actor.ctx, { action: 'app.release_delete', entityType: 'app', entityId: appId, metadata: { releaseId, versionCode: Number(release.version_code), versionName: release.version_name } }, trx);
    });
    if (!(await this.apps.fileInUse(appId, release.sha256))) await appStorage.removeRelease(appId, release.sha256);
    return this.get(actor.hotelScope, appId);
  }

  /**
   * Sets which of the actor's hotels have the app, at which release and whether it is on the home
   * screen. Hotels outside the actor's access are left as they are; hotels left out lose the app
   * from their home screen (TVs keep what is installed).
   */
  async setHotels(actor: Actor, appId: string, input: HotelAppInput[]): Promise<ManagedApp> {
    const row = await this.apps.find(appId);
    if (!row) throw Errors.notFound('App');
    const invalid = (message: string) => Errors.validation([{ path: 'hotels', message }]);
    const wanted = new Map(input.map((h) => [h.hotelId, h]));
    if (wanted.size !== input.length) throw invalid('A hotel is listed twice');
    if (input.some((h) => !canAccessHotel(actor.hotelScope, h.hotelId))) throw invalid('One or more hotels do not exist or are outside your access');
    const hotelRepo = new HotelRepository();
    for (const h of input) if (!(await hotelRepo.findById(h.hotelId))) throw invalid('One or more hotels do not exist or are outside your access');
    const releaseIds = new Set((await this.apps.releases([appId])).map((r) => r.id));
    if (input.some((h) => h.releaseId !== null && !releaseIds.has(h.releaseId))) throw invalid('Choose a version of this app');

    const current = new Map((await this.apps.rollouts([appId])).filter((h) => canAccessHotel(actor.hotelScope, h.hotel_id)).map((h) => [h.hotel_id, h]));
    const removed = [...current.keys()].filter((h) => !wanted.has(h));
    const changed = input.filter((h) => {
      const c = current.get(h.hotelId);
      return !c || c.release_id !== h.releaseId || !!c.show_on_home !== h.showOnHome;
    });
    if (!removed.length && !changed.length) return this.get(actor.hotelScope, appId);
    await db.transaction(async (trx) => {
      const repo = new AppRepository(trx);
      await repo.removeRollouts(appId, removed);
      for (const h of changed) {
        const position = current.get(h.hotelId)?.position ?? (await repo.nextPosition(h.hotelId));
        await repo.upsertRollout({ hotel_id: h.hotelId, app_id: appId, release_id: h.releaseId, show_on_home: h.showOnHome, position });
      }
      await auditService.record(
        actor.ctx,
        { action: 'app.rollout', entityType: 'app', entityId: appId, metadata: { set: changed.map((h) => ({ hotelId: h.hotelId, releaseId: h.releaseId, showOnHome: h.showOnHome })), removed } },
        trx,
      );
    });
    this.notify([...removed, ...changed.map((h) => h.hotelId)]);
    return this.get(actor.hotelScope, appId);
  }

  async installs(scope: HotelScope, appId: string, hotelId?: string): Promise<DeviceAppInstall[]> {
    const row = await this.apps.find(appId);
    if (!row) throw Errors.notFound('App');
    if (hotelId) assertHotelAccess(scope, hotelId);
    const hotelIds = (await this.apps.rollouts([appId])).map((h) => h.hotel_id).filter((h) => canAccessHotel(scope, h) && (!hotelId || h === hotelId));
    return (await this.apps.installs(appId, row.package_name, hotelIds)).map((r) => ({
      deviceId: r.device_id,
      deviceName: r.device_name,
      hotelId: r.hotel_id,
      hotelName: r.hotel_name,
      roomNumber: r.room_number,
      online: r.status !== 'offline',
      versionCode: r.version_code === null ? null : Number(r.version_code),
      versionName: r.version_name,
      state: installState(r),
      error: r.error,
      targetVersionCode: r.target_version_code === null ? null : Number(r.target_version_code),
      reportedAt: toIso(r.reported_at),
    }));
  }

  /** The order of a hotel's apps on its TVs' home screen. */
  async setOrder(actor: Actor, hotelId: string, appIds: string[]): Promise<DeviceApp[]> {
    assertHotelAccess(actor.hotelScope, hotelId);
    const current = (await this.apps.hotelApps(hotelId)).map((a) => a.id);
    if (appIds.length !== current.length || new Set(appIds).size !== appIds.length || appIds.some((id) => !current.includes(id))) {
      throw Errors.validation([{ path: 'appIds', message: "List each of the hotel's apps once" }]);
    }
    await db.transaction(async (trx) => {
      await new AppRepository(trx).setPositions(hotelId, appIds);
      await auditService.record(actor.ctx, { action: 'app.reorder', entityType: 'hotel', entityId: hotelId, metadata: { appIds } }, trx);
    });
    this.notify([hotelId]);
    return this.forHotel(hotelId);
  }

  async hotelApps(scope: HotelScope, hotelId: string): Promise<DeviceApp[]> {
    assertHotelAccess(scope, hotelId);
    return this.forHotel(hotelId);
  }

  /** A hotel's apps as its TVs get them, in home-screen order. */
  async forHotel(hotelId: string): Promise<DeviceApp[]> {
    return (await this.apps.hotelApps(hotelId)).map((a) => ({
      appId: a.id,
      packageName: a.package_name,
      label: a.label,
      iconUrl: appIconUrl(a),
      showOnHome: !!a.show_on_home,
      release: a.release_id
        ? { id: a.release_id, versionCode: Number(a.version_code), versionName: a.version_name ?? '', sha256: a.sha256!, sizeBytes: Number(a.size_bytes), downloadPath: releaseDownloadPath(a.release_id) }
        : null,
    }));
  }

  /** Stores what a TV reports about the apps it should have. */
  async report(deviceId: string, input: DeviceAppReport): Promise<void> {
    const now = nowIso();
    await new AppRepository().saveDeviceApps(
      deviceId,
      input.apps.map((a) => ({
        device_id: deviceId, package_name: a.packageName, version_code: a.versionCode, version_name: a.versionName?.slice(0, 100) ?? null,
        state: a.state, error: a.error?.slice(0, 500) ?? null, reported_at: now,
      })),
    );
  }

  /** The APK a TV may download: only a release its hotel currently rolls out. */
  async deviceDownload(deviceId: string, releaseId: string): Promise<{ path: string; fileName: string; sha256: string }> {
    const device = await new DeviceRepository().findById(deviceId);
    const release = await this.apps.releaseById(releaseId);
    if (!device?.hotel_id || !release) throw Errors.notFound('Release');
    const rolledOut = (await this.apps.hotelApps(device.hotel_id)).some((a) => a.release_id === releaseId);
    if (!rolledOut) throw Errors.notFound('Release');
    const app = await this.apps.find(release.app_id);
    return { path: appStorage.apkPath(release.app_id, release.sha256), fileName: `${app?.package_name ?? 'app'}-${release.version_code}.apk`, sha256: release.sha256 };
  }
}

export const appService = new AppService();
