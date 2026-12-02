import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import type {
  DeviceOta,
  DeviceOtaReport,
  LauncherBuild,
  OtaCampaign,
  OtaCampaignAction,
  OtaCampaignInput,
  OtaCampaignStatus,
  OtaDeviceProgress,
  OtaDeviceState,
  OtaProgress,
} from '@hle/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { appVersion } from '../config/version.js';
import { db } from '../database/knex.js';
import { eventBus } from '../realtime/event-bus.js';
import { DeviceRepository } from '../repositories/device.repository.js';
import {
  OtaRepository,
  type LauncherBuildListRow,
  type OtaCampaignListRow,
  type OtaCampaignRow,
  type OtaDeviceRow,
} from '../repositories/ota.repository.js';
import { isUniqueViolation } from '../utils/db-errors.js';
import { Errors } from '../utils/errors.js';
import { nowIso, parseJson, toIso, toIsoRequired } from '../utils/time.js';
import { APK_UPLOAD_DIR, appStorage } from './app-storage.js';
import { auditService } from './audit.service.js';
import { commandService } from './command.service.js';
import { ALL_HOTELS, canAccessHotel, type HotelScope } from './hotel-scope.js';
import { systemContext, type RequestContext } from './request-context.js';
import type { Actor } from './user.service.js';

/** Launcher builds are stored with app APKs, in a folder of their own. */
const BUILD_FOLDER = 'launcher';
export const buildDownloadPath = (buildId: string) => `/api/v1/device/ota/builds/${buildId}/apk`;

/**
 * A TV's fixed place in a campaign's rollout, 0-99. A TV is reached when it is below the rollout
 * percentage, so raising the percentage only ever adds TVs.
 */
export function rolloutBucket(campaignId: string, deviceId: string): number {
  return createHash('sha256').update(`${campaignId}:${deviceId}`).digest().readUInt32BE(0) % 100;
}

interface Targeting {
  id: string;
  /** Set for a one-TV campaign: it reaches that TV and no other. */
  deviceId?: string | null;
  tags: string[];
  rolloutPercent: number;
  buildVersionCode: number;
}

/** Whether the campaign covers the TV (its tags) and reaches it (rollout percentage). */
export function coverage(c: Targeting, device: { id: string; tags: string[] }): 'reached' | 'not_yet' | 'excluded' {
  if (c.deviceId) return c.deviceId === device.id ? 'reached' : 'excluded';
  if (c.tags.length && !device.tags.some((t) => c.tags.includes(t))) return 'excluded';
  return rolloutBucket(c.id, device.id) < c.rolloutPercent ? 'reached' : 'not_yet';
}

/** A TV's state in a campaign: its launcher version wins, then what it reported. */
export function deviceState(row: Pick<OtaDeviceRow, 'launcher_version_code' | 'state'>, buildVersionCode: number): OtaDeviceState {
  if (row.launcher_version_code !== null && Number(row.launcher_version_code) >= buildVersionCode) return 'updated';
  return (row.state as OtaDeviceState | null) ?? 'waiting';
}

const toBuild = (r: LauncherBuildListRow, devices: Map<number, number>): LauncherBuild => ({
  id: r.id,
  versionCode: Number(r.version_code),
  versionName: r.version_name,
  minSdk: r.min_sdk === null ? null : Number(r.min_sdk),
  targetSdk: r.target_sdk === null ? null : Number(r.target_sdk),
  sizeBytes: Number(r.size_bytes),
  sha256: r.sha256,
  notes: r.notes,
  uploadedBy: r.uploaded_by_email,
  uploadedAt: toIsoRequired(r.uploaded_at),
  deviceCount: devices.get(Number(r.version_code)) ?? 0,
  campaignCount: Number(r.campaign_count),
});

const targeting = (c: OtaCampaignListRow): Targeting => ({
  id: c.id,
  deviceId: c.device_id,
  tags: parseJson<string[]>(c.tags) ?? [],
  rolloutPercent: Number(c.rollout_percent),
  buildVersionCode: Number(c.build_version_code),
});

/** Statuses each action moves from, and to. */
const TRANSITIONS: Record<OtaCampaignAction, { from: OtaCampaignStatus[]; to: OtaCampaignStatus }> = {
  start: { from: ['draft'], to: 'running' },
  pause: { from: ['running'], to: 'paused' },
  resume: { from: ['paused'], to: 'running' },
  cancel: { from: ['draft', 'running', 'paused'], to: 'cancelled' },
};

const PAST: Record<OtaCampaignAction, string> = { start: 'started', pause: 'paused', resume: 'resumed', cancel: 'cancelled' };

/** A TV's row and tags when the caller has them already. */
interface KnownDevice {
  device: { hotel_id: string | null; launcher_version_code?: number | string | null };
  tags: string[];
}

export class OtaService {
  constructor(private readonly ota = new OtaRepository()) {}

  // ---- Builds ----

  async listBuilds(scope: HotelScope): Promise<LauncherBuild[]> {
    const [rows, devices] = await Promise.all([this.ota.builds(), this.ota.deviceCountsByVersion(scope)]);
    return rows.map((r) => toBuild(r, devices));
  }

  private async getBuild(scope: HotelScope, id: string): Promise<LauncherBuild> {
    const build = (await this.listBuilds(scope)).find((b) => b.id === id);
    if (!build) throw Errors.notFound('Build');
    return build;
  }

  /** Adds an uploaded launcher APK. Only the configured launcher package is accepted. */
  async uploadBuild(actor: Actor, tmpFile: string, notes: string): Promise<LauncherBuild> {
    const id = await this.addBuild(actor.ctx, tmpFile, notes);
    return this.getBuild(actor.hotelScope, id);
  }

  /**
   * Adds the launcher APK of a release from the server itself (`update.sh`), so each release shows
   * under Launcher updates without an upload. The file is copied, not moved. A version already there
   * is left as it is.
   */
  async importReleaseBuild(file: string, notes: string): Promise<{ build: LauncherBuild; added: boolean }> {
    const info = await appStorage.inspect(file);
    const existing = await this.ota.buildByVersion(info.versionCode);
    if (existing) return { build: await this.getBuild(ALL_HOTELS, existing.id), added: false };
    await mkdir(APK_UPLOAD_DIR, { recursive: true });
    const tmpFile = path.join(APK_UPLOAD_DIR, `release-${randomUUID()}.apk`);
    await copyFile(file, tmpFile);
    const id = await this.addBuild(systemContext, tmpFile, notes);
    return { build: await this.getBuild(ALL_HOTELS, id), added: true };
  }

  /**
   * Lists the launcher APKs the release image carries (`BUNDLED_LAUNCHER_DIR`) under Launcher
   * updates, so every server update brings its TV app along. Problems are logged, never fatal.
   */
  async importBundledBuilds(dir = env.BUNDLED_LAUNCHER_DIR): Promise<void> {
    if (!dir) return;
    let files: string[];
    try {
      files = (await readdir(dir)).filter((f) => f.endsWith('.apk')).sort();
    } catch {
      return;
    }
    for (const f of files) {
      try {
        const { build, added } = await this.importReleaseBuild(path.join(dir, f), `Included in release ${appVersion}`);
        if (added) logger.info({ versionCode: build.versionCode, versionName: build.versionName }, 'Listed the launcher of this release under Launcher updates');
      } catch (err) {
        logger.warn({ err, file: f }, 'Could not list the bundled launcher APK under Launcher updates');
      }
    }
  }

  private async addBuild(ctx: RequestContext, tmpFile: string, notes: string): Promise<string> {
    try {
      const info = await appStorage.inspect(tmpFile);
      if (info.packageName !== env.LAUNCHER_PACKAGE) {
        throw Errors.validation([{ path: 'apk', message: `This is ${info.packageName}, not the launcher (${env.LAUNCHER_PACKAGE}). Upload apps under Apps.` }]);
      }
      const same = await this.ota.buildByVersion(info.versionCode);
      if (same) throw Errors.conflict(`Launcher ${same.version_name || same.version_code} (code ${info.versionCode}) is already uploaded`);
      const id = randomUUID();
      await appStorage.keep(tmpFile, BUILD_FOLDER, info.sha256);
      try {
        await db.transaction(async (trx) => {
          await new OtaRepository(trx).insertBuild({
            id, version_code: info.versionCode, version_name: info.versionName, min_sdk: info.minSdk, target_sdk: info.targetSdk,
            size_bytes: info.size, sha256: info.sha256, notes, uploaded_by: ctx.actorId, uploaded_at: nowIso(),
          });
          await auditService.record(
            ctx,
            { action: 'ota.build_upload', entityType: 'launcher_build', entityId: id, metadata: { versionCode: info.versionCode, versionName: info.versionName, sha256: info.sha256, sizeBytes: info.size } },
            trx,
          );
        });
      } catch (err) {
        if (!(await db('launcher_builds').where({ sha256: info.sha256 }).first())) await appStorage.removeRelease(BUILD_FOLDER, info.sha256);
        if (isUniqueViolation(err)) throw Errors.conflict('This version was uploaded at the same moment by someone else');
        throw err;
      }
      return id;
    } finally {
      await appStorage.discard(tmpFile);
    }
  }

  async updateBuild(actor: Actor, id: string, notes: string): Promise<LauncherBuild> {
    const row = await this.ota.build(id);
    if (!row) throw Errors.notFound('Build');
    if (row.notes !== notes) {
      await db.transaction(async (trx) => {
        await new OtaRepository(trx).updateBuild(id, { notes });
        await auditService.record(actor.ctx, { action: 'ota.build_update', entityType: 'launcher_build', entityId: id, metadata: { changes: ['notes'] } }, trx);
      });
    }
    return this.getBuild(actor.hotelScope, id);
  }

  async deleteBuild(actor: Actor, id: string): Promise<void> {
    const row = await this.ota.build(id);
    if (!row) throw Errors.notFound('Build');
    const used = await this.ota.campaignsUsing(id);
    if (used) throw Errors.conflict(`${used} ${used === 1 ? 'campaign uses' : 'campaigns use'} this build. Delete ${used === 1 ? 'it' : 'them'} first.`);
    await db.transaction(async (trx) => {
      await new OtaRepository(trx).deleteBuild(id);
      await auditService.record(actor.ctx, { action: 'ota.build_delete', entityType: 'launcher_build', entityId: id, metadata: { versionCode: Number(row.version_code), versionName: row.version_name } }, trx);
    });
    if (!(await db('launcher_builds').where({ sha256: row.sha256 }).first())) await appStorage.removeRelease(BUILD_FOLDER, row.sha256);
  }

  // ---- Campaigns ----

  /** The campaign's TVs within the scope, with their state. */
  private async campaignDevices(c: OtaCampaignListRow, hotelIds: string[], scope: HotelScope) {
    const t = targeting(c);
    const { rows, tags } = await this.ota.devices(c.id, hotelIds.filter((h) => canAccessHotel(scope, h)));
    return rows.flatMap((r) => {
      const cover = coverage(t, { id: r.device_id, tags: tags.get(r.device_id) ?? [] });
      if (cover === 'excluded') return [];
      const state = deviceState(r, t.buildVersionCode);
      // TVs already on the build (or newer) need nothing, whatever their rollout bucket.
      return [{ row: r, state, reached: cover === 'reached' || state === 'updated' }];
    });
  }

  private progress(devices: { state: OtaDeviceState; reached: boolean }[]): OtaProgress {
    const out: OtaProgress = { targeted: 0, updated: 0, inProgress: 0, failed: 0, waiting: 0, notYetReached: 0 };
    for (const d of devices) {
      if (!d.reached) {
        out.notYetReached++;
        continue;
      }
      out.targeted++;
      if (d.state === 'updated') out.updated++;
      else if (d.state === 'failed' || d.state === 'needs_device_owner') out.failed++;
      else if (d.state === 'waiting') out.waiting++;
      else out.inProgress++;
    }
    return out;
  }

  private async toCampaigns(rows: OtaCampaignListRow[], scope: HotelScope): Promise<OtaCampaign[]> {
    const hotels = await this.ota.campaignHotels(rows.map((r) => r.id));
    const out: OtaCampaign[] = [];
    for (const r of rows) {
      const all = hotels.get(r.id) ?? [];
      const visible = all.filter((h) => canAccessHotel(scope, h.id));
      if (!visible.length && all.length) continue;
      const devices = await this.campaignDevices(r, all.map((h) => h.id), scope);
      out.push({
        id: r.id,
        name: r.name,
        buildId: r.build_id,
        buildVersionCode: Number(r.build_version_code),
        buildVersionName: r.build_version_name,
        status: r.status as OtaCampaignStatus,
        hotels: visible,
        device: r.device_id ? { id: r.device_id, name: r.device_name ?? '' } : null,
        tags: parseJson<string[]>(r.tags) ?? [],
        rolloutPercent: Number(r.rollout_percent),
        windowStart: r.window_start,
        windowEnd: r.window_end,
        pauseAfterFailures: Number(r.pause_after_failures),
        progress: this.progress(devices),
        createdBy: r.created_by_email,
        createdAt: toIsoRequired(r.created_at),
        updatedAt: toIsoRequired(r.updated_at),
        startedAt: toIso(r.started_at),
        completedAt: toIso(r.completed_at),
      });
    }
    return out;
  }

  async listCampaigns(scope: HotelScope): Promise<OtaCampaign[]> {
    return this.toCampaigns(await this.ota.listCampaigns(), scope);
  }

  async getCampaign(scope: HotelScope, id: string): Promise<OtaCampaign> {
    const row = await this.ota.campaign(id);
    const [campaign] = row ? await this.toCampaigns([row], scope) : [];
    if (!campaign) throw Errors.notFound('Campaign');
    return campaign;
  }

  /** A campaign the actor may change: every hotel in it is within their access. */
  private async editable(actor: Actor, id: string): Promise<{ row: OtaCampaignListRow; hotelIds: string[] }> {
    const row = await this.ota.campaign(id);
    const hotelIds = ((await this.ota.campaignHotels([id])).get(id) ?? []).map((h) => h.id);
    if (!row || (hotelIds.length && !hotelIds.some((h) => canAccessHotel(actor.hotelScope, h)))) throw Errors.notFound('Campaign');
    if (hotelIds.some((h) => !canAccessHotel(actor.hotelScope, h))) throw Errors.forbidden('This campaign includes hotels outside your access, so you cannot change it');
    return { row, hotelIds };
  }

  private async checkInput(actor: Actor, input: OtaCampaignInput): Promise<void> {
    const invalid = (path: string, message: string) => Errors.validation([{ path, message }]);
    if (!(await this.ota.build(input.buildId))) throw invalid('buildId', 'Choose an uploaded build');
    const hotelIds = [...new Set(input.hotelIds)];
    const found = (await db('hotels').whereIn('id', hotelIds).select('id')) as { id: string }[];
    if (found.length !== hotelIds.length || hotelIds.some((h) => !canAccessHotel(actor.hotelScope, h))) throw invalid('hotelIds', 'One or more hotels do not exist or are outside your access');
  }

  private notify(hotelIds: string[]): void {
    for (const hotelId of new Set(hotelIds)) eventBus.emit('device.config_changed', { hotelId });
  }

  async createCampaign(actor: Actor, input: OtaCampaignInput): Promise<OtaCampaign> {
    await this.checkInput(actor, input);
    const id = randomUUID();
    const now = nowIso();
    await db.transaction(async (trx) => {
      const repo = new OtaRepository(trx);
      await repo.insertCampaign({
        id, name: input.name, build_id: input.buildId, status: 'draft', tags: JSON.stringify([...new Set(input.tags)]), rollout_percent: input.rolloutPercent,
        window_start: input.windowStart, window_end: input.windowEnd, pause_after_failures: input.pauseAfterFailures,
        device_id: null, created_by: actor.ctx.actorId, created_at: now, updated_at: now, started_at: null, completed_at: null,
      });
      await repo.setCampaignHotels(id, [...new Set(input.hotelIds)]);
      await auditService.record(actor.ctx, { action: 'ota.campaign_create', entityType: 'ota_campaign', entityId: id, metadata: { name: input.name, buildId: input.buildId, hotelIds: input.hotelIds, rolloutPercent: input.rolloutPercent } }, trx);
    });
    return this.getCampaign(actor.hotelScope, id);
  }

  /**
   * Drafts and paused campaigns can change anything. A running one can change its name, window and
   * failure limit, and widen its rollout; its build, hotels and tags stay fixed while TVs update.
   */
  async updateCampaign(actor: Actor, id: string, input: OtaCampaignInput): Promise<OtaCampaign> {
    const { row, hotelIds } = await this.editable(actor, id);
    const status = row.status as OtaCampaignStatus;
    if (status === 'completed' || status === 'cancelled') throw Errors.conflict(`The campaign is ${status}; start a new one instead`);
    await this.checkInput(actor, input);
    const tags = [...new Set(input.tags)];
    const wantedHotels = [...new Set(input.hotelIds)];
    if (status === 'running') {
      const sameTargets = input.buildId === row.build_id && JSON.stringify([...wantedHotels].sort()) === JSON.stringify([...hotelIds].sort())
        && JSON.stringify([...tags].sort()) === JSON.stringify([...(parseJson<string[]>(row.tags) ?? [])].sort());
      if (!sameTargets) throw Errors.conflict('Pause the campaign to change its build, hotels or tags');
      if (input.rolloutPercent < Number(row.rollout_percent)) throw Errors.conflict('A running campaign can only widen its rollout; pause it to narrow it');
    }
    const patch: Partial<OtaCampaignRow> = {
      name: input.name, build_id: input.buildId, tags: JSON.stringify(tags), rollout_percent: input.rolloutPercent,
      window_start: input.windowStart, window_end: input.windowEnd, pause_after_failures: input.pauseAfterFailures, updated_at: nowIso(),
    };
    await db.transaction(async (trx) => {
      const repo = new OtaRepository(trx);
      await repo.updateCampaign(id, patch);
      await repo.setCampaignHotels(id, wantedHotels);
      await auditService.record(actor.ctx, { action: 'ota.campaign_update', entityType: 'ota_campaign', entityId: id, metadata: { ...input, tags } }, trx);
    });
    if (status === 'running') this.notify([...hotelIds, ...wantedHotels]);
    return this.getCampaign(actor.hotelScope, id);
  }

  async act(actor: Actor, id: string, action: OtaCampaignAction): Promise<OtaCampaign> {
    const { row, hotelIds } = await this.editable(actor, id);
    const t = TRANSITIONS[action];
    if (!hotelIds.length) throw Errors.conflict('Add at least one hotel first');
    const now = nowIso();
    const patch: Partial<OtaCampaignRow> = { status: t.to, updated_at: now, ...(action === 'start' ? { started_at: now } : {}) };
    await db.transaction(async (trx) => {
      if (!(await new OtaRepository(trx).transition(id, t.from, patch))) throw Errors.conflict(`A ${row.status} campaign cannot be ${PAST[action]}`);
      await auditService.record(actor.ctx, { action: `ota.campaign_${action}`, entityType: 'ota_campaign', entityId: id, metadata: { from: row.status, to: t.to } }, trx);
    });
    this.notify(hotelIds);
    return this.getCampaign(actor.hotelScope, id);
  }

  /**
   * Installs a build on one TV now: a running campaign that reaches only that TV, at any time of
   * day. An online TV gets it at once; an offline one when it next connects. The TV's earlier
   * one-TV campaigns that have not finished are cancelled, so the latest choice wins.
   */
  async installOnDevice(actor: Actor, deviceId: string, buildId: string): Promise<OtaCampaign> {
    const device = await new DeviceRepository().findById(deviceId);
    if (!device || (device.hotel_id && !canAccessHotel(actor.hotelScope, device.hotel_id))) throw Errors.notFound('TV');
    if (!device.hotel_id) throw Errors.conflict('Add this TV to a hotel first');
    const build = await this.ota.build(buildId);
    if (!build) throw Errors.validation([{ path: 'buildId', message: 'Choose an uploaded build' }]);
    const current = device.launcher_version_code == null ? null : Number(device.launcher_version_code);
    if (current !== null && Number(build.version_code) <= current) {
      throw Errors.conflict('This TV already runs this version or a newer one. Android cannot go back to an older launcher, so choose a newer build');
    }
    const id = randomUUID();
    const now = nowIso();
    const hotelId = device.hotel_id;
    await db.transaction(async (trx) => {
      const repo = new OtaRepository(trx);
      const cancelled = await repo.cancelForDevice(deviceId, now);
      await repo.insertCampaign({
        id, name: `${build.version_name || build.version_code} on ${device.name}`.slice(0, 120), build_id: build.id, status: 'running', tags: '[]', rollout_percent: 100,
        window_start: '00:00', window_end: '00:00', pause_after_failures: 0, device_id: deviceId,
        created_by: actor.ctx.actorId, created_at: now, updated_at: now, started_at: now, completed_at: null,
      });
      await repo.setCampaignHotels(id, [hotelId]);
      await auditService.record(actor.ctx, {
        action: 'ota.install_on_device', entityType: 'ota_campaign', entityId: id,
        metadata: { deviceId, deviceName: device.name, buildId: build.id, versionCode: Number(build.version_code), cancelledEarlier: cancelled },
      }, trx);
    });
    eventBus.emit('device.config_changed', { deviceId });
    // Launchers up to 1.3.2 install only while their home screen shows: bring it up now. It closes
    // whatever is on screen, which is what "Install now" asks for.
    if (device.status !== 'offline') {
      try {
        await commandService.create(actor, { type: 'go_home', target: { deviceIds: [deviceId] }, payload: {}, ttlMinutes: 10 });
      } catch (err) {
        logger.warn({ err, deviceId }, 'Could not show the home screen for an install');
      }
    }
    return this.getCampaign(actor.hotelScope, id);
  }

  async deleteCampaign(actor: Actor, id: string): Promise<void> {
    const { row } = await this.editable(actor, id);
    if (row.status === 'running' || row.status === 'paused') throw Errors.conflict('Cancel the campaign before deleting it');
    await db.transaction(async (trx) => {
      await new OtaRepository(trx).deleteCampaign(id);
      await auditService.record(actor.ctx, { action: 'ota.campaign_delete', entityType: 'ota_campaign', entityId: id, metadata: { name: row.name, status: row.status } }, trx);
    });
  }

  async devices(scope: HotelScope, id: string, state?: OtaDeviceState): Promise<OtaDeviceProgress[]> {
    const campaign = await this.getCampaign(scope, id);
    const row = (await this.ota.campaign(id))!;
    const devices = await this.campaignDevices(row, campaign.hotels.map((h) => h.id), scope);
    return devices
      .filter((d) => d.reached && (!state || d.state === state))
      .map(({ row: r, state: s }) => ({
        deviceId: r.device_id,
        deviceName: r.device_name,
        hotelId: r.hotel_id,
        hotelName: r.hotel_name,
        roomNumber: r.room_number,
        online: r.status !== 'offline',
        launcherVersion: r.launcher_version,
        launcherVersionCode: r.launcher_version_code === null ? null : Number(r.launcher_version_code),
        state: s,
        error: s === 'failed' || s === 'needs_device_owner' || s === 'waiting' ? r.error : null,
        updatedAt: toIso(r.state_updated_at),
      }));
  }

  // ---- TVs ----

  /** The running campaign that reaches this TV with a build newer than its launcher, if any. */
  private async campaignFor(deviceId: string, known?: KnownDevice): Promise<OtaCampaignListRow | undefined> {
    const device = known?.device ?? (await new DeviceRepository().findById(deviceId));
    if (!device?.hotel_id) return undefined;
    const code = device.launcher_version_code == null ? null : Number(device.launcher_version_code);
    const tags = known?.tags ?? (await this.ota.deviceTags(deviceId));
    const running = await this.ota.runningForHotel(device.hotel_id);
    // A build picked for this TV alone comes before hotel-wide campaigns.
    return [...running.filter((c) => c.device_id === deviceId), ...running.filter((c) => c.device_id !== deviceId)].find(
      (c) => (code === null || Number(c.build_version_code) > code) && coverage(targeting(c), { id: deviceId, tags }) === 'reached',
    );
  }

  /** The update a TV should install now, if any. `known` saves loading the TV and its tags again. */
  async forDevice(deviceId: string, known?: KnownDevice): Promise<DeviceOta | null> {
    const c = await this.campaignFor(deviceId, known);
    if (!c) return null;
    return {
      campaignId: c.id,
      build: {
        id: c.build_id, versionCode: Number(c.build_version_code), versionName: c.build_version_name, sha256: c.build_sha256,
        sizeBytes: Number(c.build_size_bytes), downloadPath: buildDownloadPath(c.build_id),
      },
      windowStart: c.window_start,
      windowEnd: c.window_end,
      immediate: !!c.device_id,
    };
  }

  /**
   * Stores a TV's progress. Too many failures pause the campaign; the campaign completes once it
   * reaches every TV and all of them are updated.
   */
  async report(deviceId: string, input: DeviceOtaReport): Promise<void> {
    const c = await this.ota.campaign(input.campaignId);
    if (!c) throw Errors.notFound('Campaign');
    const device = await new DeviceRepository().findById(deviceId);
    const hotelIds = ((await this.ota.campaignHotels([c.id])).get(c.id) ?? []).map((h) => h.id);
    if (!device?.hotel_id || !hotelIds.includes(device.hotel_id)) throw Errors.notFound('Campaign');
    await this.ota.saveState({ campaign_id: c.id, device_id: deviceId, state: input.state, error: input.error?.slice(0, 500) ?? null, updated_at: nowIso() });
    if (c.status !== 'running') return;

    await this.settle(c, hotelIds, input.state === 'failed' || input.state === 'needs_device_owner');
  }

  /** A TV started a different launcher version: running campaigns of its hotel may be done now. */
  async launcherChanged(deviceId: string): Promise<void> {
    const device = await new DeviceRepository().findById(deviceId);
    if (!device?.hotel_id) return;
    for (const c of await this.ota.runningForHotel(device.hotel_id)) {
      await this.settle(c, ((await this.ota.campaignHotels([c.id])).get(c.id) ?? []).map((h) => h.id), false);
    }
  }

  /** Pauses a running campaign that hit its failure limit, or completes one where every TV is updated. */
  private async settle(c: OtaCampaignListRow, hotelIds: string[], failed: boolean): Promise<void> {
    const progress = this.progress(await this.campaignDevices(c, hotelIds, { all: true }));
    const limit = Number(c.pause_after_failures);
    if (failed && limit > 0 && progress.failed >= limit) {
      if (await this.ota.transition(c.id, ['running'], { status: 'paused', updated_at: nowIso() })) {
        await auditService.recordSafe(systemContext, { action: 'ota.campaign_pause', entityType: 'ota_campaign', entityId: c.id, metadata: { reason: 'failures', failed: progress.failed, limit } });
        this.notify(hotelIds);
      }
    } else if (Number(c.rollout_percent) === 100 && progress.notYetReached === 0 && progress.targeted > 0 && progress.updated === progress.targeted) {
      const now = nowIso();
      if (await this.ota.transition(c.id, ['running'], { status: 'completed', completed_at: now, updated_at: now })) {
        await auditService.recordSafe(systemContext, { action: 'ota.campaign_complete', entityType: 'ota_campaign', entityId: c.id, metadata: { updated: progress.updated } });
        this.notify(hotelIds);
      }
    }
  }

  /** The build a TV may download: only the one its campaign currently offers it. */
  async deviceDownload(deviceId: string, buildId: string): Promise<{ path: string; fileName: string; sha256: string }> {
    const c = await this.campaignFor(deviceId);
    if (!c || c.build_id !== buildId) throw Errors.notFound('Build');
    return { path: appStorage.apkPath(BUILD_FOLDER, c.build_sha256), fileName: `${env.LAUNCHER_PACKAGE}-${c.build_version_code}.apk`, sha256: c.build_sha256 };
  }
}

export const otaService = new OtaService();
