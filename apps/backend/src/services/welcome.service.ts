import {
  DEFAULT_WELCOME_SETTINGS,
  tileTitle,
  welcomeLabels,
  wifiQrPayload,
  type DeviceWelcome,
  type MediaKind,
  type MealHours,
  type ReceptionCallResult,
  type Translations,
  type WelcomeAssetRef,
  type WelcomeScreen,
  type WelcomeScreenSettings,
  type WeatherReport,
} from '@hle/shared';
import { db } from '../database/knex.js';
import { hotelGuestLanguages, type HotelRow } from '../models/fleet.model.js';
import { eventBus } from '../realtime/event-bus.js';
import { DeviceRepository } from '../repositories/device.repository.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { MediaRepository, type MediaAssetListRow } from '../repositories/media.repository.js';
import { RoomRepository } from '../repositories/room.repository.js';
import { StayRepository } from '../repositories/stay.repository.js';
import { WelcomeRepository } from '../repositories/welcome.repository.js';
import { secretBox } from '../security/secret-box.js';
import { Errors } from '../utils/errors.js';
import { localDate, nowIso, parseJson, toIso } from '../utils/time.js';
import { alertService } from './alert.service.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import { mediaService } from './media.service.js';
import type { Actor } from './user.service.js';
import { weatherService } from './weather.service.js';

/** Alert raised when a guest presses "Call reception" on the TV. */
export const RECEPTION_CALL_ALERT = 'guest_call_request';

const obj = <T extends object>(defaults: T, stored: unknown): T =>
  stored && typeof stored === 'object' && !Array.isArray(stored) ? { ...defaults, ...(stored as Partial<T>) } : defaults;

/** Reads stored settings, filling in anything added to WelcomeScreenSettings after they were saved. */
export function readWelcomeSettings(raw: unknown): WelcomeScreenSettings {
  const s = parseJson<Partial<WelcomeScreenSettings>>(raw) ?? {};
  const d = DEFAULT_WELCOME_SETTINGS;
  return {
    ...d,
    ...s,
    wifi: obj(d.wifi, s.wifi),
    clock: obj(d.clock, s.clock),
    weather: obj(d.weather, s.weather),
    checkOut: obj(d.checkOut, s.checkOut),
    breakfast: obj(d.breakfast, s.breakfast),
    lunch: obj(d.lunch, s.lunch),
    dinner: obj(d.dinner, s.dinner),
    alarm: obj(d.alarm, s.alarm),
    streaming: obj(d.streaming, s.streaming),
    reception: obj(d.reception, s.reception),
    intro: obj(d.intro, s.intro),
    languageSwitcher: obj(d.languageSwitcher, s.languageSwitcher),
    opening: obj(d.opening, s.opening),
    cast: obj(d.cast, s.cast),
    returning: obj(d.returning, s.returning),
    seasons: Array.isArray(s.seasons) ? s.seasons : d.seasons,
    tiles: Array.isArray(s.tiles) ? s.tiles.map((t) => ({ ...t, links: Array.isArray(t.links) ? t.links : [] })) : d.tiles,
    promotions: Array.isArray(s.promotions) ? s.promotions : d.promotions,
  };
}

/** Every library file the settings name, with the kind each place needs. */
export function referencedAssets(s: WelcomeScreenSettings): { id: string; kind: MediaKind; path: string }[] {
  const out: { id: string; kind: MediaKind; path: string }[] = [];
  if (s.photoAssetId) out.push({ id: s.photoAssetId, kind: 'image', path: 'photoAssetId' });
  s.tiles.forEach((t, i) => t.imageAssetId && out.push({ id: t.imageAssetId, kind: 'image', path: `tiles.${i}.imageAssetId` }));
  s.promotions.forEach((p, i) => p.imageAssetId && out.push({ id: p.imageAssetId, kind: 'image', path: `promotions.${i}.imageAssetId` }));
  if (s.intro.videoAssetId) out.push({ id: s.intro.videoAssetId, kind: 'video', path: 'intro.videoAssetId' });
  if (s.intro.musicAssetId) out.push({ id: s.intro.musicAssetId, kind: 'audio', path: 'intro.musicAssetId' });
  if (s.alarm.soundAssetId) out.push({ id: s.alarm.soundAssetId, kind: 'audio', path: 'alarm.soundAssetId' });
  s.seasons.forEach((p, i) => p.photoAssetId && out.push({ id: p.photoAssetId, kind: 'image', path: `seasons.${i}.photoAssetId` }));
  return out;
}

const toRef = (a: MediaAssetListRow): WelcomeAssetRef => ({
  id: a.id,
  name: a.name,
  kind: a.kind === 'video' ? 'video' : a.kind === 'audio' ? 'audio' : 'image',
  url: mediaService.libraryUrl(a.file),
  thumbnailUrl: a.thumbnail_file ? mediaService.libraryUrl(a.thumbnail_file) : null,
});

/** Only the languages the hotel offers, trimmed, without empty entries. */
const offeredOnly = (t: Translations, languages: string[]): Translations =>
  Object.fromEntries(Object.entries(t).filter(([l, v]) => languages.includes(l) && v.trim()).map(([l, v]) => [l, v.trim()]));

export class WelcomeService {
  constructor(
    private readonly repo = new WelcomeRepository(),
    private readonly media = new MediaRepository(),
  ) {}

  private async hotel(scope: HotelScope, hotelId: string): Promise<HotelRow> {
    assertHotelAccess(scope, hotelId, 'Hotel');
    const row = await new HotelRepository().findById(hotelId);
    if (!row) throw Errors.notFound('Hotel');
    return row;
  }

  async get(scope: HotelScope, hotelId: string): Promise<WelcomeScreen> {
    const hotel = await this.hotel(scope, hotelId);
    const row = await this.repo.find(hotelId);
    const settings = readWelcomeSettings(row?.settings);
    const assets = await this.media.assetsByIds([...new Set(referencedAssets(settings).map((a) => a.id))]);
    return {
      hotelId,
      settings,
      assets: Object.fromEntries(assets.map((a) => [a.id, toRef(a)])),
      updatedBy: row?.updated_by_email ?? null,
      updatedAt: toIso(row?.updated_at),
      webPageKey: hotel.web_page_key ?? null,
    };
  }

  async update(actor: Actor, hotelId: string, settings: WelcomeScreenSettings): Promise<WelcomeScreen> {
    await this.hotel(actor.hotelScope, hotelId);
    const refs = referencedAssets(settings);
    const ids = [...new Set(refs.map((r) => r.id))];
    const found = new Map((await this.media.assetsByIds(ids)).map((a) => [a.id, a]));
    const issues = refs.flatMap((r) => {
      const a = found.get(r.id);
      if (!a) return [{ path: r.path, message: 'The media file no longer exists' }];
      if (a.kind !== r.kind) return [{ path: r.path, message: `Choose ${r.kind === 'audio' ? 'a music file' : `an ${r.kind === 'image' ? 'image' : 'video'}`}` }];
      return [];
    });
    if (issues.length) throw Errors.validation(issues);
    const previous = await this.repo.find(hotelId);
    await db.transaction(async (trx) => {
      await this.repo.withTransaction(trx).save({ hotel_id: hotelId, settings, updated_by: actor.ctx.actorId, updated_at: nowIso() }, ids);
      await auditService.record(
        actor.ctx,
        {
          action: 'welcome.update',
          entityType: 'hotel',
          entityId: hotelId,
          metadata: { enabled: settings.enabled, wasEnabled: previous ? readWelcomeSettings(previous.settings).enabled : null, tiles: settings.tiles.length, promotions: settings.promotions.length, intro: settings.intro.mode },
        },
        trx,
      );
    });
    eventBus.emit('device.config_changed', { hotelId });
    return this.get(actor.hotelScope, hotelId);
  }

  /** What the hotel's TVs show at power-on; null while the welcome screen is switched off. */
  async forDevice(hotel: HotelRow): Promise<DeviceWelcome | null> {
    const row = await this.repo.find(hotel.id);
    if (!row) return null;
    const s = readWelcomeSettings(row.settings);
    if (!s.enabled) return null;
    const assets = new Map((await this.media.assetsByIds([...new Set(referencedAssets(s).map((a) => a.id))])).map((a) => [a.id, a]));
    const url = (id: string | null) => {
      const a = id ? assets.get(id) : undefined;
      return a ? mediaService.libraryUrl(a.file) : null;
    };
    const languages = hotelGuestLanguages(hotel);
    const fallback = hotel.default_language;
    const ssid = hotel.wifi_ssid.trim();
    const password = secretBox.open(hotel.wifi_password);
    const phone = s.reception.phone.trim() || hotel.phone.trim();
    const today = localDate(hotel.timezone);
    const meal = (m: MealHours) => (m.enabled ? { startTime: m.startTime, endTime: m.endTime, note: offeredOnly(m.note, languages) } : null);
    const introUrl = s.intro.mode === 'video' ? url(s.intro.videoAssetId) : s.intro.mode === 'music' ? url(s.intro.musicAssetId) : null;
    return {
      showOn: s.showOn,
      photoUrl: url(s.photoAssetId),
      showGuestName: s.showGuestName,
      showRoomNumber: s.showRoomNumber,
      wifi: s.wifi.enabled && ssid ? { ssid, password, security: s.wifi.security, showQr: s.wifi.showQr, qrPayload: wifiQrPayload(ssid, password, s.wifi.security) } : null,
      showClock: s.clock.enabled,
      weather: s.weather.enabled && s.weather.latitude !== null && s.weather.longitude !== null ? { unit: s.weather.unit, locationName: s.weather.locationName } : null,
      checkOutTime: s.checkOut.enabled ? hotel.check_out_time : null,
      breakfast: meal(s.breakfast),
      lunch: meal(s.lunch),
      dinner: meal(s.dinner),
      reception: s.reception.enabled && (phone || s.reception.callButton) ? { phone, extension: s.reception.extension.trim(), callButton: s.reception.callButton } : null,
      tiles: s.tiles
        .filter((t) => t.enabled)
        .map((t) => ({
          id: t.id,
          kind: t.kind,
          title: Object.fromEntries(languages.map((l) => [l, tileTitle(t, l, fallback)])),
          body: offeredOnly(t.body, languages),
          imageUrl: url(t.imageAssetId),
          items: t.items.map((i) => ({ name: offeredOnly(i.name, languages), description: offeredOnly(i.description, languages), price: i.price })),
          links: t.links.filter((l) => l.enabled && l.url.trim()).map((l) => ({ id: l.id, label: offeredOnly(l.label, languages), url: l.url.trim() })),
        }))
        .filter((t) => Object.values(t.title).some(Boolean)),
      promotions: s.promotions
        .filter((p) => p.enabled && (!p.endDate || p.endDate >= today))
        .map((p) => ({
          id: p.id,
          title: offeredOnly(p.title, languages),
          body: offeredOnly(p.body, languages),
          imageUrl: url(p.imageAssetId),
          startDate: p.startDate,
          endDate: p.endDate,
          daysOfWeek: p.daysOfWeek,
          startTime: p.startTime,
          endTime: p.endTime,
        })),
      intro: s.intro.mode !== 'none' && introUrl ? { mode: s.intro.mode, url: introUrl, volumePercent: s.intro.volumePercent, maxSeconds: s.intro.maxSeconds } : null,
      languages,
      languageSwitcher: s.languageSwitcher.enabled && languages.length > 1,
      labels: Object.fromEntries(languages.map((l) => [l, welcomeLabels(l)])),
      alarm: s.alarm.enabled
        ? { soundUrl: url(s.alarm.soundAssetId), volumePercent: s.alarm.volumePercent, snoozeMinutes: s.alarm.snoozeMinutes, ringMinutes: s.alarm.ringMinutes }
        : null,
      streaming: s.streaming.enabled ? { apps: s.streaming.apps, showOtherApps: s.streaming.showOtherApps, hiddenPackages: s.streaming.hiddenPackages } : null,
      opening: s.opening.enabled ? { tagline: offeredOnly(s.opening.tagline, languages), seconds: s.opening.seconds } : null,
      cast: s.cast.enabled,
      returning: s.returning.enabled ? { title: offeredOnly(s.returning.title, languages), message: offeredOnly(s.returning.message, languages) } : null,
      seasons: s.seasons
        .filter((p) => p.enabled && p.endDate >= today)
        .map((p) => ({
          id: p.id,
          title: offeredOnly(p.title, languages),
          message: offeredOnly(p.message, languages),
          photoUrl: url(p.photoAssetId),
          startDate: p.startDate,
          endDate: p.endDate,
        })),
    };
  }

  /** Weather for a TV's hotel; null when the hotel shows none. */
  async weatherForHotel(hotelId: string | null): Promise<WeatherReport | null> {
    if (!hotelId) return null;
    const row = await this.repo.find(hotelId);
    if (!row) return null;
    const s = readWelcomeSettings(row.settings);
    if (!s.enabled || !s.weather.enabled || s.weather.latitude === null || s.weather.longitude === null) return null;
    return weatherService.current(s.weather.latitude, s.weather.longitude, s.weather.unit);
  }

  /** A guest pressed "Call reception": staff see an alert (and its notifications) to call the room back. */
  async receptionCall(deviceId: string): Promise<ReceptionCallResult> {
    const device = await new DeviceRepository().findById(deviceId);
    if (!device?.hotel_id) throw Errors.notFound('Hotel');
    const row = await this.repo.find(device.hotel_id);
    const s = readWelcomeSettings(row?.settings);
    if (!row || !s.enabled || !s.reception.enabled || !s.reception.callButton) throw Errors.conflict('This hotel does not take call requests from TVs');
    const room = device.room_id ? await new RoomRepository().findById(device.room_id) : undefined;
    const stay = room ? await new StayRepository().findOpen(room.id) : undefined;
    const where = room ? `Room ${room.number}` : device.name;
    const alert = await alertService.raise({
      hotelId: device.hotel_id,
      deviceId: device.id,
      type: RECEPTION_CALL_ALERT,
      severity: 'warning',
      message: `${where} asks reception to call${stay ? ` (${stay.guest_name})` : ''}`,
      details: { roomNumber: room?.number ?? null, guestName: stay?.guest_name ?? null, deviceName: device.name },
      ignoreMaintenance: true,
    });
    return { status: alert ? 'requested' : 'pending' };
  }
}

export const welcomeService = new WelcomeService();
