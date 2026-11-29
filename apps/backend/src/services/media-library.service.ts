import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import {
  MEDIA_AUDIO_MAX_BYTES,
  MEDIA_AUDIO_MIME_TYPES,
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_IMAGE_MIME_TYPES,
  type DeviceMediaSchedule,
  type MediaAsset,
  type MediaKind,
  type MediaPlacement,
  type MediaSchedule,
  type MediaScheduleInput,
  type Playlist,
  type PlaylistInput,
} from '@hle/shared';
import { db } from '../database/knex.js';
import { eventBus } from '../realtime/event-bus.js';
import {
  MediaRepository,
  type MediaAssetListRow,
  type MediaScheduleListRow,
  type MediaScheduleRow,
  type PlaylistItemRow,
  type PlaylistListRow,
} from '../repositories/media.repository.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { isUniqueViolation } from '../utils/db-errors.js';
import { Errors } from '../utils/errors.js';
import { localDate, nowIso, parseJson, toIsoRequired } from '../utils/time.js';
import { AudioError, readAudio } from '../utils/audio.js';
import { readVideo, VideoError } from '../utils/video.js';
import { WelcomeRepository } from '../repositories/welcome.repository.js';
import { appStorage } from './app-storage.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, canAccessHotel, type HotelScope } from './hotel-scope.js';
import { mediaService } from './media.service.js';
import type { Actor } from './user.service.js';

export interface UploadedFile {
  path: string;
  mimetype: string;
  originalname: string;
  size: number;
}

const assetKind = (kind: string): MediaKind => (kind === 'video' || kind === 'audio' ? kind : 'image');

export function toAsset(r: MediaAssetListRow): MediaAsset {
  return {
    id: r.id,
    name: r.name,
    kind: assetKind(r.kind),
    mimeType: r.mime_type,
    width: r.width === null ? null : Number(r.width),
    height: r.height === null ? null : Number(r.height),
    durationSeconds: r.duration_seconds === null ? null : Number(r.duration_seconds),
    sizeBytes: Number(r.size_bytes),
    sha256: r.sha256,
    url: mediaService.libraryUrl(r.file),
    thumbnailUrl: r.thumbnail_file ? mediaService.libraryUrl(r.thumbnail_file) : null,
    playlistCount: Number(r.playlist_count),
    uploadedBy: r.uploaded_by_email,
    createdAt: toIsoRequired(r.created_at),
  };
}

/** Seconds one pass takes; null when a video's length is unknown. */
export function playlistSeconds(items: { kind: MediaKind; durationSeconds: number; videoSeconds: number | null }[]): number | null {
  let total = 0;
  for (const i of items) {
    if (i.kind === 'video') {
      if (i.videoSeconds === null) return null;
      total += i.videoSeconds;
    } else total += i.durationSeconds;
  }
  return Math.round(total);
}

/** Whether a schedule reaches a TV with these tags. */
export const reachesTags = (scheduleTags: string[], deviceTags: string[]) => !scheduleTags.length || scheduleTags.some((t) => deviceTags.includes(t));

const nameFromFile = (original: string) => original.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim().slice(0, 200) || 'Untitled';

export class MediaLibraryService {
  constructor(private readonly repo = new MediaRepository()) {}

  // ---- Assets ----

  async listAssets(filter: { kind?: MediaKind; search?: string }): Promise<MediaAsset[]> {
    return (await this.repo.listAssets(filter)).map(toAsset);
  }

  async getAsset(id: string): Promise<MediaAsset> {
    const row = await this.repo.findAsset(id);
    if (!row) throw Errors.notFound('Media');
    return toAsset(row);
  }

  /** Stores an uploaded image (resized for TVs), or a video or music file (checked, kept as uploaded). */
  async upload(actor: Actor, upload: UploadedFile, name?: string): Promise<MediaAsset> {
    const id = randomUUID();
    let row: Parameters<MediaRepository['insertAsset']>[0];
    try {
      const base = { id, name: name?.trim() || nameFromFile(upload.originalname), uploaded_by: actor.ctx.actorId, created_at: nowIso() };
      if ((MEDIA_IMAGE_MIME_TYPES as readonly string[]).includes(upload.mimetype)) {
        if (upload.size > MEDIA_IMAGE_MAX_BYTES) throw Errors.validation([{ path: 'file', message: `Images can be up to ${MEDIA_IMAGE_MAX_BYTES / 1024 / 1024} MB` }]);
        const image = await mediaService.saveLibraryImage(await readFile(upload.path));
        row = {
          ...base, kind: 'image', mime_type: 'image/jpeg', file: image.file, thumbnail_file: image.thumbnail,
          width: image.width, height: image.height, duration_seconds: null, size_bytes: image.sizeBytes, sha256: image.sha256,
        };
      } else if ((MEDIA_AUDIO_MIME_TYPES as readonly string[]).includes(upload.mimetype)) {
        if (upload.size > MEDIA_AUDIO_MAX_BYTES) throw Errors.validation([{ path: 'file', message: `Music files can be up to ${MEDIA_AUDIO_MAX_BYTES / 1024 / 1024} MB` }]);
        let info;
        try {
          info = await readAudio(upload.path);
        } catch (err) {
          if (err instanceof AudioError) throw Errors.validation([{ path: 'file', message: err.message }]);
          throw err;
        }
        const { sha256, size } = await appStorage.sha256(upload.path);
        const file = await mediaService.keepLibraryFile(upload.path, sha256, info.container);
        row = {
          ...base, kind: 'audio', mime_type: info.mimeType, file, thumbnail_file: null,
          width: null, height: null, duration_seconds: info.durationSeconds, size_bytes: size, sha256,
        };
      } else {
        let info;
        try {
          info = await readVideo(upload.path);
        } catch (err) {
          if (err instanceof VideoError) throw Errors.validation([{ path: 'file', message: err.message }]);
          throw err;
        }
        const { sha256, size } = await appStorage.sha256(upload.path);
        const file = await mediaService.keepLibraryFile(upload.path, sha256, info.container);
        row = {
          ...base, kind: 'video', mime_type: info.container === 'mp4' ? 'video/mp4' : 'video/webm', file, thumbnail_file: null,
          width: info.width, height: info.height, duration_seconds: info.durationSeconds, size_bytes: size, sha256,
        };
      }
    } finally {
      await rm(upload.path, { force: true });
    }
    await db.transaction(async (trx) => {
      await this.repo.withTransaction(trx).insertAsset(row);
      await auditService.record(actor.ctx, { action: 'media.upload', entityType: 'media', entityId: id, metadata: { name: row.name, kind: row.kind, sizeBytes: Number(row.size_bytes) } }, trx);
    });
    return this.getAsset(id);
  }

  async renameAsset(actor: Actor, id: string, name: string): Promise<MediaAsset> {
    const row = await this.repo.findAsset(id);
    if (!row) throw Errors.notFound('Media');
    if (row.name !== name) {
      await db.transaction(async (trx) => {
        await this.repo.withTransaction(trx).renameAsset(id, name);
        await auditService.record(actor.ctx, { action: 'media.rename', entityType: 'media', entityId: id, metadata: { from: row.name, to: name } }, trx);
      });
    }
    return this.getAsset(id);
  }

  async deleteAsset(actor: Actor, id: string): Promise<void> {
    const row = await this.repo.findAsset(id);
    if (!row) throw Errors.notFound('Media');
    const playlists = await this.repo.playlistNamesUsing(id);
    if (playlists.length) {
      throw Errors.conflict(`${row.name} is in ${playlists.length === 1 ? 'the playlist' : 'the playlists'} ${playlists.join(', ')}. Remove it there first.`);
    }
    const hotels = await new WelcomeRepository().hotelNamesUsing(id);
    if (hotels.length) {
      const names = hotels.map((h) => (canAccessHotel(actor.hotelScope, h.id) ? h.name : 'another hotel'));
      throw Errors.conflict(`${row.name} is on the welcome screen of ${[...new Set(names)].join(', ')}. Remove it there first.`);
    }
    await db.transaction(async (trx) => {
      await this.repo.withTransaction(trx).deleteAsset(id);
      await auditService.record(actor.ctx, { action: 'media.delete', entityType: 'media', entityId: id, metadata: { name: row.name, kind: row.kind } }, trx);
    });
    const unused: string[] = [];
    for (const f of [row.file, row.thumbnail_file]) if (f && !(await this.repo.fileInUse(f))) unused.push(f);
    await mediaService.removeLibraryFiles(unused);
  }

  // ---- Playlists ----

  private async toPlaylists(rows: PlaylistListRow[], scope: HotelScope): Promise<Playlist[]> {
    const items = await this.repo.items(rows.map((r) => r.id));
    const assets = new Map((await this.repo.assetsByIds([...new Set(items.map((i) => i.asset_id))])).map((a) => [a.id, toAsset(a)]));
    const counts = await this.repo.scheduleCounts(scope);
    const byPlaylist = new Map<string, PlaylistItemRow[]>();
    for (const i of items) byPlaylist.set(i.playlist_id, [...(byPlaylist.get(i.playlist_id) ?? []), i]);
    return rows.map((r) => {
      const detail = (byPlaylist.get(r.id) ?? []).map((i) => ({ assetId: i.asset_id, durationSeconds: Number(i.duration_seconds), asset: assets.get(i.asset_id)! }));
      return {
        id: r.id,
        name: r.name,
        items: detail,
        totalSeconds: detail.length ? playlistSeconds(detail.map((d) => ({ kind: d.asset.kind, durationSeconds: d.durationSeconds, videoSeconds: d.asset.durationSeconds }))) : 0,
        scheduleCount: counts.get(r.id) ?? 0,
        updatedBy: r.updated_by_email,
        updatedAt: toIsoRequired(r.updated_at),
      };
    });
  }

  async listPlaylists(scope: HotelScope): Promise<Playlist[]> {
    return this.toPlaylists(await this.repo.listPlaylists(), scope);
  }

  async getPlaylist(scope: HotelScope, id: string): Promise<Playlist> {
    const row = await this.repo.findPlaylist(id);
    if (!row) throw Errors.notFound('Playlist');
    return (await this.toPlaylists([row], scope))[0]!;
  }

  private async checkItems(input: PlaylistInput): Promise<void> {
    const ids = [...new Set(input.items.map((i) => i.assetId))];
    const found = await this.repo.assetsByIds(ids);
    if (found.length !== ids.length) throw Errors.validation([{ path: 'items', message: 'One or more media files no longer exist' }]);
    if (found.some((a) => a.kind === 'audio')) throw Errors.validation([{ path: 'items', message: 'Playlists take images and videos; music is for the welcome screen' }]);
  }

  private async savePlaylist(fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('A playlist with this name already exists');
      throw err;
    }
  }

  async createPlaylist(actor: Actor, input: PlaylistInput): Promise<Playlist> {
    await this.checkItems(input);
    const id = randomUUID();
    const now = nowIso();
    await this.savePlaylist(() =>
      db.transaction(async (trx) => {
        const repo = this.repo.withTransaction(trx);
        await repo.insertPlaylist({ id, name: input.name, updated_by: actor.ctx.actorId, created_at: now, updated_at: now });
        await repo.replaceItems(id, input.items);
        await auditService.record(actor.ctx, { action: 'playlist.create', entityType: 'playlist', entityId: id, metadata: { name: input.name, items: input.items.length } }, trx);
      }),
    );
    return this.getPlaylist(actor.hotelScope, id);
  }

  /** Hotels playing the playlist; staff limited to some hotels cannot change what other hotels show. */
  private async assertPlaylistEditable(scope: HotelScope, id: string): Promise<string[]> {
    const hotels = await this.repo.hotelsPlaying(id);
    if (hotels.some((h) => !canAccessHotel(scope, h.id))) throw Errors.forbidden('Hotels outside your access play this playlist, so you cannot change it');
    return hotels.map((h) => h.id);
  }

  async updatePlaylist(actor: Actor, id: string, input: PlaylistInput): Promise<Playlist> {
    const existing = await this.repo.findPlaylist(id);
    if (!existing) throw Errors.notFound('Playlist');
    const hotels = await this.assertPlaylistEditable(actor.hotelScope, id);
    await this.checkItems(input);
    await this.savePlaylist(() =>
      db.transaction(async (trx) => {
        const repo = this.repo.withTransaction(trx);
        await repo.updatePlaylist(id, { name: input.name, updated_by: actor.ctx.actorId, updated_at: nowIso() });
        await repo.replaceItems(id, input.items);
        await auditService.record(actor.ctx, { action: 'playlist.update', entityType: 'playlist', entityId: id, metadata: { name: input.name, items: input.items.length } }, trx);
      }),
    );
    this.notify(hotels);
    return this.getPlaylist(actor.hotelScope, id);
  }

  async deletePlaylist(actor: Actor, id: string): Promise<void> {
    const existing = await this.repo.findPlaylist(id);
    if (!existing) throw Errors.notFound('Playlist');
    const hotels = await this.repo.hotelsPlaying(id);
    if (hotels.length) {
      throw Errors.conflict(`${existing.name} is scheduled in ${hotels.map((h) => (canAccessHotel(actor.hotelScope, h.id) ? h.name : 'another hotel')).join(', ')}. Delete those schedules first.`);
    }
    await db.transaction(async (trx) => {
      await this.repo.withTransaction(trx).deletePlaylist(id);
      await auditService.record(actor.ctx, { action: 'playlist.delete', entityType: 'playlist', entityId: id, metadata: { name: existing.name } }, trx);
    });
  }

  // ---- Schedules ----

  private async toSchedules(rows: MediaScheduleListRow[]): Promise<MediaSchedule[]> {
    const devices = await this.repo.hotelDeviceTags([...new Set(rows.map((r) => r.hotel_id))]);
    return rows.map((r) => {
      const tags = parseJson<string[]>(r.tags) ?? [];
      return {
        id: r.id,
        name: r.name,
        hotelId: r.hotel_id,
        hotelName: r.hotel_name,
        hotelTimezone: r.hotel_timezone,
        playlistId: r.playlist_id,
        playlistName: r.playlist_name,
        placement: r.placement as MediaPlacement,
        tags,
        startDate: r.start_date,
        endDate: r.end_date,
        daysOfWeek: parseJson<number[]>(r.days_of_week) ?? [],
        startTime: r.start_time,
        endTime: r.end_time,
        idleMinutes: Number(r.idle_minutes),
        priority: Number(r.priority),
        enabled: Boolean(r.enabled),
        deviceCount: (devices.get(r.hotel_id) ?? []).filter((d) => reachesTags(tags, d)).length,
        updatedBy: r.updated_by_email,
        updatedAt: toIsoRequired(r.updated_at),
      };
    });
  }

  async listSchedules(scope: HotelScope, filter: { hotelId?: string; playlistId?: string }): Promise<MediaSchedule[]> {
    return this.toSchedules(await this.repo.listSchedules(scope, filter));
  }

  async getSchedule(scope: HotelScope, id: string): Promise<MediaSchedule> {
    const row = await this.repo.findSchedule(id);
    if (!row || !canAccessHotel(scope, row.hotel_id)) throw Errors.notFound('Schedule');
    return (await this.toSchedules([row]))[0]!;
  }

  private async checkSchedule(scope: HotelScope, input: MediaScheduleInput): Promise<void> {
    if (!canAccessHotel(scope, input.hotelId) || !(await new HotelRepository().findById(input.hotelId))) {
      throw Errors.validation([{ path: 'hotelId', message: 'The hotel does not exist or is outside your access' }]);
    }
    if (!(await this.repo.findPlaylist(input.playlistId))) throw Errors.validation([{ path: 'playlistId', message: 'The playlist does not exist' }]);
    if (input.startDate && input.endDate && input.endDate < input.startDate) throw Errors.validation([{ path: 'endDate', message: 'The end date is before the start date' }]);
  }

  private scheduleRow(actor: Actor, input: MediaScheduleInput): Omit<MediaScheduleRow, 'id' | 'created_at'> {
    return {
      name: input.name,
      hotel_id: input.hotelId,
      playlist_id: input.playlistId,
      placement: input.placement,
      tags: JSON.stringify([...new Set(input.tags)].sort()),
      start_date: input.startDate,
      end_date: input.endDate,
      days_of_week: JSON.stringify([...new Set(input.daysOfWeek)].sort()),
      start_time: input.startTime,
      end_time: input.endTime,
      idle_minutes: input.idleMinutes,
      priority: input.priority,
      enabled: input.enabled,
      updated_by: actor.ctx.actorId,
      updated_at: nowIso(),
    };
  }

  async createSchedule(actor: Actor, input: MediaScheduleInput): Promise<MediaSchedule> {
    await this.checkSchedule(actor.hotelScope, input);
    const id = randomUUID();
    const row = { id, created_at: nowIso(), ...this.scheduleRow(actor, input) };
    await db.transaction(async (trx) => {
      await this.repo.withTransaction(trx).insertSchedule(row);
      await auditService.record(actor.ctx, { action: 'media_schedule.create', entityType: 'media_schedule', entityId: id, metadata: { name: input.name, hotelId: input.hotelId, playlistId: input.playlistId, placement: input.placement } }, trx);
    });
    this.notify([input.hotelId]);
    return this.getSchedule(actor.hotelScope, id);
  }

  async updateSchedule(actor: Actor, id: string, input: MediaScheduleInput): Promise<MediaSchedule> {
    const existing = await this.repo.findSchedule(id);
    if (!existing || !canAccessHotel(actor.hotelScope, existing.hotel_id)) throw Errors.notFound('Schedule');
    await this.checkSchedule(actor.hotelScope, input);
    await db.transaction(async (trx) => {
      await this.repo.withTransaction(trx).updateSchedule(id, this.scheduleRow(actor, input));
      await auditService.record(actor.ctx, { action: 'media_schedule.update', entityType: 'media_schedule', entityId: id, metadata: { name: input.name, hotelId: input.hotelId, playlistId: input.playlistId, placement: input.placement, enabled: input.enabled } }, trx);
    });
    this.notify([existing.hotel_id, input.hotelId]);
    return this.getSchedule(actor.hotelScope, id);
  }

  async deleteSchedule(actor: Actor, id: string): Promise<void> {
    const existing = await this.repo.findSchedule(id);
    if (!existing) throw Errors.notFound('Schedule');
    assertHotelAccess(actor.hotelScope, existing.hotel_id, 'Schedule');
    await db.transaction(async (trx) => {
      await this.repo.withTransaction(trx).deleteSchedule(id);
      await auditService.record(actor.ctx, { action: 'media_schedule.delete', entityType: 'media_schedule', entityId: id, metadata: { name: existing.name, hotelId: existing.hotel_id } }, trx);
    });
    this.notify([existing.hotel_id]);
  }

  private notify(hotelIds: string[]): void {
    for (const hotelId of new Set(hotelIds)) eventBus.emit('device.config_changed', { hotelId });
  }

  // ---- TVs ----

  /** The schedules that reach a TV, with what to download and play; ended and empty ones left out. */
  async forDevice(hotel: { id: string; timezone: string }, deviceTags: string[]): Promise<DeviceMediaSchedule[]> {
    const schedules = (await this.repo.currentForHotel(hotel.id, localDate(hotel.timezone))).filter((s) => reachesTags(parseJson<string[]>(s.tags) ?? [], deviceTags));
    if (!schedules.length) return [];
    const items = await this.repo.items([...new Set(schedules.map((s) => s.playlist_id))]);
    const assets = new Map((await this.repo.assetsByIds([...new Set(items.map((i) => i.asset_id))])).map((a) => [a.id, a]));
    const out: DeviceMediaSchedule[] = [];
    for (const s of schedules) {
      const list = items.filter((i) => i.playlist_id === s.playlist_id).flatMap((i) => {
        const a = assets.get(i.asset_id);
        if (!a) return [];
        const kind = assetKind(a.kind);
        return [{
          assetId: a.id,
          kind,
          url: mediaService.libraryUrl(a.file),
          sha256: a.sha256,
          sizeBytes: Number(a.size_bytes),
          // Videos play to their end; 0 when the file does not state its length.
          durationSeconds: kind === 'video' ? (a.duration_seconds === null ? 0 : Number(a.duration_seconds)) : Number(i.duration_seconds),
        }];
      });
      if (!list.length) continue;
      out.push({
        id: s.id,
        placement: s.placement as MediaPlacement,
        startDate: s.start_date,
        endDate: s.end_date,
        daysOfWeek: parseJson<number[]>(s.days_of_week) ?? [],
        startTime: s.start_time,
        endTime: s.end_time,
        idleMinutes: Number(s.idle_minutes),
        priority: Number(s.priority),
        items: list,
      });
    }
    return out;
  }
}

export const mediaLibraryService = new MediaLibraryService();
