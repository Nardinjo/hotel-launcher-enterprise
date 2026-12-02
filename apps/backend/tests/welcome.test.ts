import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import type { Express } from 'express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WELCOME_SETTINGS,
  promotionsForDay,
  tileTitle,
  translate,
  weatherCondition,
  welcomeLabels,
  wifiQrPayload,
  WELCOME_LABELS,
  GUEST_LANGUAGES,
  type Alert,
  type DeviceConfig,
  type DeviceRegistrationResponse,
  type Hotel,
  type MediaAsset,
  type Paginated,
  type WelcomeScreen,
  type WelcomeScreenSettings,
} from '@hle/shared';
import { eventBus } from '../src/realtime/event-bus.js';
import { readWelcomeSettings } from '../src/services/welcome.service.js';
import { WeatherService, weatherService } from '../src/services/weather.service.js';
import { sniffAudio } from '../src/utils/audio.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
let tv: DeviceRegistrationResponse;
let photo: MediaAsset;
let clip: MediaAsset;
let music: MediaAsset;
const api = () => request(app);
const deviceAuth = (d: DeviceRegistrationResponse) => ({ Authorization: `Device ${d.deviceId}:${d.deviceSecret}` });
const tvConfig = async () => (await api().get('/api/v1/device/config').set(deviceAuth(tv)).expect(200)).body as DeviceConfig;
const welcomeUrl = () => `/api/v1/hotels/${hotel.id}/welcome`;
const changed: { hotelId?: string; deviceId?: string }[] = [];
const off = eventBus.on('device.config_changed', (e) => changed.push(e));

/** A tiny MP3: an ID3 tag followed by one MPEG-1 Layer III frame header. */
const MP3 = Buffer.concat([Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00', 'latin1'), Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(400)]);

const settings = (over: Partial<WelcomeScreenSettings> = {}): WelcomeScreenSettings => ({ ...structuredClone(DEFAULT_WELCOME_SETTINGS), enabled: true, ...over });

async function enroll(h: Hotel, hardwareId: string) {
  const code = (await api().post(`/api/v1/hotels/${h.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  return (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId }).expect(201)).body as DeviceRegistrationResponse;
}

const upload = async (file: Buffer | string, filename: string, contentType: string) =>
  (await api().post('/api/v1/media/assets').set(auth(token)).attach('file', file, { filename, contentType }).expect(201)).body as MediaAsset;

/** Answers Open-Meteo requests; every other request goes through. */
function mockOpenMeteo(handler: (url: URL) => unknown) {
  const real = globalThis.fetch;
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (!url.host.includes('open-meteo.com')) return real(input, init);
    const body = handler(url);
    if (body instanceof Error) throw body;
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
}

const forecast = (temperature = 18.6, code = 2) => ({
  current: { time: 1_764_428_400, temperature_2m: temperature, weather_code: code, is_day: 1 },
  daily: { temperature_2m_max: [21.2], temperature_2m_min: [9.7] },
});

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotel = (
    await api()
      .post('/api/v1/hotels')
      .set(auth(token))
      .send({
        code: 'WELCOME', name: 'Hotel Welcome', timezone: 'Europe/Tirane', phone: '+355 4 222 3333', defaultLanguage: 'en', guestLanguages: ['en', 'de'],
        welcomeMessages: { en: 'Welcome to Hotel Welcome', de: 'Willkommen im Hotel Welcome' }, wifiSsid: 'Guest;Net', wifiPassword: 'pa:ss', checkOutTime: '11:00',
      })
      .expect(201)
  ).body as Hotel;
  tv = await enroll(hotel, 'welcome-tv-room-01');
  const png = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#336699' } }).png().toBuffer();
  photo = await upload(png, 'lobby.png', 'image/png');
  clip = await upload(path.join(import.meta.dirname, 'fixtures', 'clip.mp4'), 'clip.mp4', 'video/mp4');
  music = await upload(MP3, 'lounge.mp3', 'audio/mpeg');
});

afterEach(() => {
  vi.restoreAllMocks();
  weatherService.clear();
});

afterAll(() => off());

describe('shared rules', () => {
  it('builds a Wi-Fi QR payload phones understand, escaping special characters', () => {
    expect(wifiQrPayload('Hotel Guest', 'secret123', 'WPA')).toBe('WIFI:T:WPA;S:Hotel Guest;P:secret123;;');
    expect(wifiQrPayload('Guest;Net', 'pa:ss"1\\', 'WPA')).toBe('WIFI:T:WPA;S:Guest\\;Net;P:pa\\:ss\\"1\\\\;;');
    expect(wifiQrPayload('Open', '', 'WPA')).toBe('WIFI:T:nopass;S:Open;;');
    expect(wifiQrPayload('Open', 'ignored', 'nopass')).toBe('WIFI:T:nopass;S:Open;;');
  });

  it("picks today's promotions by day, dates and end time", () => {
    const happyHour = { startDate: null, endDate: null, daysOfWeek: [5], startTime: '17:00', endTime: '19:00' };
    const at = (date: string, day: number, minute: number) => ({ date, day, minute });
    expect(promotionsForDay([happyHour], at('2026-11-27', 5, 10 * 60))).toHaveLength(1);
    expect(promotionsForDay([happyHour], at('2026-11-27', 5, 18 * 60 + 59))).toHaveLength(1);
    expect(promotionsForDay([happyHour], at('2026-11-27', 5, 19 * 60))).toHaveLength(0);
    expect(promotionsForDay([happyHour], at('2026-11-28', 6, 10 * 60))).toHaveLength(0);
    const dated = { ...happyHour, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '00:00', endTime: '00:00', startDate: '2026-12-01', endDate: '2026-12-24' };
    expect(promotionsForDay([dated], at('2026-11-30', 1, 600))).toHaveLength(0);
    expect(promotionsForDay([dated], at('2026-12-24', 4, 1439))).toHaveLength(1);
    expect(promotionsForDay([dated], at('2026-12-25', 5, 0))).toHaveLength(0);
    const lateBar = { ...happyHour, startTime: '22:00', endTime: '02:00' };
    expect(promotionsForDay([lateBar], at('2026-11-27', 5, 23 * 60))).toHaveLength(1);
    expect(promotionsForDay([{ ...happyHour, enabled: false }], at('2026-11-27', 5, 600))).toHaveLength(0);
  });

  it('translates with fallbacks and names built-in tiles in every language', () => {
    expect(translate({ en: 'Spa', de: ' Wellness ' }, 'de', 'en')).toBe('Wellness');
    expect(translate({ en: 'Spa' }, 'fr', 'en')).toBe('Spa');
    expect(translate({ it: 'Terme' }, 'fr', 'en')).toBe('Terme');
    expect(translate({}, 'fr', 'en')).toBe('');
    expect(tileTitle({ kind: 'spa', title: {} }, 'de', 'en')).toBe('Spa');
    expect(tileTitle({ kind: 'about', title: {} }, 'sq', 'en')).toBe('Rreth hotelit');
    expect(tileTitle({ kind: 'dining', title: {} }, 'fr-CA', 'en')).toBe('Restaurant et room service');
    expect(tileTitle({ kind: 'nearby', title: { en: 'Explore Tirana' } }, 'en', 'en')).toBe('Explore Tirana');
    expect(tileTitle({ kind: 'custom', title: {} }, 'en', 'en')).toBe('');
    expect(welcomeLabels('xx').welcome).toBe('Welcome');
    // Every guest language has every word.
    expect(Object.keys(WELCOME_LABELS).sort()).toEqual(Object.keys(GUEST_LANGUAGES).sort());
    const keys = Object.keys(WELCOME_LABELS.en!).sort();
    for (const [lang, labels] of Object.entries(WELCOME_LABELS)) {
      expect(Object.keys(labels).sort(), lang).toEqual(keys);
      for (const [k, v] of Object.entries(labels)) expect(v.trim(), `${lang}.${k}`).not.toBe('');
    }
  });

  it('maps WMO weather codes to conditions', () => {
    expect([0, 1, 2, 3, 45, 53, 63, 71, 81, 86, 95, 99].map(weatherCondition)).toEqual(
      ['clear', 'clear', 'partly_cloudy', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'showers', 'snow', 'thunderstorm', 'thunderstorm'],
    );
  });

  it('recognises music files by their first bytes', () => {
    expect(sniffAudio(MP3)).toBe('mp3');
    expect(sniffAudio(Buffer.from([0xff, 0xfb, 0x90, 0x64]))).toBe('mp3');
    expect(sniffAudio(Buffer.from([0xff, 0xf1, 0x50, 0x80]))).toBe('aac');
    expect(sniffAudio(Buffer.from('OggS\x00\x02', 'latin1'))).toBe('ogg');
    expect(sniffAudio(Buffer.from('\x00\x00\x00\x20ftypM4A ', 'latin1'))).toBe('m4a');
    expect(sniffAudio(Buffer.from('not audio'))).toBeNull();
  });

  it('fills in settings saved before a part existed', () => {
    const s = readWelcomeSettings(JSON.stringify({ enabled: true, wifi: { enabled: false } }));
    expect(s.enabled).toBe(true);
    expect(s.wifi).toEqual({ enabled: false, showQr: true, security: 'WPA' });
    expect(s.tiles.map((t) => t.kind)).toEqual(['about', 'hotel_info', 'dining', 'spa', 'nearby']);
    expect(s.lunch).toEqual(DEFAULT_WELCOME_SETTINGS.lunch);
    expect(s.alarm).toEqual(DEFAULT_WELCOME_SETTINGS.alarm);
    expect(readWelcomeSettings(null)).toEqual(DEFAULT_WELCOME_SETTINGS);
  });
});

describe('music in the media library', () => {
  it('takes MP3 files as audio and refuses fakes', async () => {
    expect(music.kind).toBe('audio');
    expect(music.mimeType).toBe('audio/mpeg');
    expect(music.url).toMatch(/^\/media\/library\/[0-9a-f]{32}\.mp3$/);
    expect(music.thumbnailUrl).toBeNull();
    await api().get(music.url).expect(200).expect('content-type', /audio\/mpeg/);
    const fake = await api().post('/api/v1/media/assets').set(auth(token)).attach('file', Buffer.from('hello world, not music'), { filename: 'x.mp3', contentType: 'audio/mpeg' });
    expect(fake.status).toBe(422);
    const listed = (await api().get('/api/v1/media/assets?kind=audio').set(auth(token)).expect(200)).body as MediaAsset[];
    expect(listed.map((a) => a.id)).toEqual([music.id]);
  });

  it('keeps music out of playlists', async () => {
    const res = await api().post('/api/v1/media/playlists').set(auth(token)).send({ name: 'With music', items: [{ assetId: music.id, durationSeconds: 10 }] });
    expect(res.status).toBe(422);
  });
});

describe('welcome screen settings', () => {
  it('starts with the defaults, switched off, and TVs get no welcome screen', async () => {
    const w = (await api().get(welcomeUrl()).set(auth(token)).expect(200)).body as WelcomeScreen;
    expect(w.settings).toEqual(DEFAULT_WELCOME_SETTINGS);
    expect(w.updatedAt).toBeNull();
    expect((await tvConfig()).welcome).toBeNull();
  });

  it('validates the settings', async () => {
    const bad: unknown[] = [
      { ...settings(), extra: true },
      settings({ showOn: 'sometimes' as never }),
      settings({ breakfast: { ...DEFAULT_WELCOME_SETTINGS.breakfast, startTime: '7am' } }),
      settings({ weather: { ...DEFAULT_WELCOME_SETTINGS.weather, enabled: true } }),
      settings({ weather: { ...DEFAULT_WELCOME_SETTINGS.weather, latitude: 41.3 } }),
      settings({ reception: { ...DEFAULT_WELCOME_SETTINGS.reception, phone: 'call us' } }),
      settings({ intro: { ...DEFAULT_WELCOME_SETTINGS.intro, mode: 'video' } }),
      settings({ intro: { ...DEFAULT_WELCOME_SETTINGS.intro, maxSeconds: 1 } }),
      settings({ tiles: [...DEFAULT_WELCOME_SETTINGS.tiles, { ...DEFAULT_WELCOME_SETTINGS.tiles[0]! }] }),
      settings({ tiles: [{ id: 'x', kind: 'custom', enabled: true, title: {}, body: {}, imageAssetId: null, items: [], links: [] }] }),
      settings({ promotions: [{ id: 'p', enabled: true, title: {}, body: {}, imageAssetId: null, startDate: null, endDate: null, daysOfWeek: [1], startTime: '17:00', endTime: '19:00' }] }),
      settings({ promotions: [{ id: 'p', enabled: true, title: { en: 'x' }, body: {}, imageAssetId: null, startDate: '2026-12-02', endDate: '2026-12-01', daysOfWeek: [1], startTime: '17:00', endTime: '19:00' }] }),
      settings({ promotions: [{ id: 'p', enabled: true, title: { en: 'x' }, body: {}, imageAssetId: null, startDate: null, endDate: null, daysOfWeek: [], startTime: '17:00', endTime: '19:00' }] }),
      settings({ tiles: [{ ...DEFAULT_WELCOME_SETTINGS.tiles[0]!, links: [{ id: 'a', enabled: true, label: {}, url: 'javascript:alert(1)' }] }] }),
      settings({ tiles: [{ ...DEFAULT_WELCOME_SETTINGS.tiles[0]!, links: ['a', 'b', 'c'].map((id) => ({ id, enabled: true, label: {}, url: 'https://x.example' })) }] }),
      settings({ opening: { enabled: true, tagline: {}, seconds: 60 } }),
      settings({ seasons: [{ id: 'xmas', enabled: true, title: {}, message: {}, photoAssetId: null, startDate: '2026-12-26', endDate: '2026-12-20' }] }),
      settings({ seasons: [{ id: 'xmas', enabled: true, title: {}, message: {}, photoAssetId: null, startDate: '20 Dec', endDate: '2026-12-26' }] }),
      settings({ seasons: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ id, enabled: true, title: {}, message: {}, photoAssetId: null, startDate: '2026-12-20', endDate: '2026-12-26' })) }),
    ];
    for (const body of bad) expect((await api().put(welcomeUrl()).set(auth(token)).send(body as object)).status, JSON.stringify(body).slice(0, 200)).toBe(422);
  });

  it('checks streaming apps are Android package names', async () => {
    const bad = await api().put(welcomeUrl()).set(auth(token)).send(settings({ streaming: { enabled: true, apps: [{ packageName: 'Netflix', label: '' }], showOtherApps: false, hiddenPackages: [] } }));
    expect(bad.status).toBe(422);
    const twice = await api().put(welcomeUrl()).set(auth(token)).send(settings({ streaming: { enabled: true, apps: [{ packageName: 'com.netflix.ninja', label: '' }, { packageName: 'com.netflix.ninja', label: 'N' }], showOtherApps: false, hiddenPackages: [] } }));
    expect(twice.status).toBe(422);
  });

  it('refuses media files that are missing or of the wrong kind', async () => {
    const wrongKind = await api().put(welcomeUrl()).set(auth(token)).send(settings({ photoAssetId: music.id }));
    expect(wrongKind.status).toBe(422);
    expect(JSON.stringify(wrongKind.body)).toContain('photoAssetId');
    const missing = await api().put(welcomeUrl()).set(auth(token)).send(settings({ intro: { ...DEFAULT_WELCOME_SETTINGS.intro, mode: 'music', musicAssetId: '00000000-0000-4000-8000-000000000000' } }));
    expect(missing.status).toBe(422);
    const videoAsMusic = await api().put(welcomeUrl()).set(auth(token)).send(settings({ intro: { ...DEFAULT_WELCOME_SETTINGS.intro, mode: 'music', musicAssetId: clip.id } }));
    expect(videoAsMusic.status).toBe(422);
  });

  it('saves everything, tells the TVs, and gives them a resolved welcome screen', async () => {
    const full = settings({
      showOn: 'new_guest',
      photoAssetId: photo.id,
      weather: { enabled: true, latitude: 41.3275, longitude: 19.8187, locationName: 'Tirana', unit: 'celsius' },
      breakfast: { enabled: true, startTime: '07:00', endTime: '10:30', note: { en: 'Restaurant, ground floor', de: 'Restaurant, Erdgeschoss', fr: 'not offered' } },
      dinner: { enabled: true, startTime: '19:00', endTime: '22:00', note: { en: 'Terrace' } },
      alarm: { enabled: true, soundAssetId: music.id, volumePercent: 40, snoozeMinutes: 5, ringMinutes: 15 },
      reception: { enabled: true, phone: '', extension: '9', callButton: true },
      tiles: [
        { id: 'hotel_info', kind: 'hotel_info', enabled: true, title: {}, body: { en: 'Pool open 8–20' }, imageAssetId: null, items: [], links: [] },
        { id: 'dining', kind: 'dining', enabled: true, title: { en: 'Room service' }, body: {}, imageAssetId: photo.id, items: [{ name: { en: 'Club sandwich', de: 'Club-Sandwich' }, description: {}, price: '€12' }], links: [
          { id: 'book', enabled: true, label: { en: 'Book a table', fr: 'not offered' }, url: 'https://hotel.example/book' },
          { id: 'menu', enabled: false, label: { en: 'Full menu' }, url: 'https://hotel.example/menu' },
        ] },
        { id: 'spa', kind: 'spa', enabled: false, title: {}, body: {}, imageAssetId: null, items: [], links: [] },
        { id: 'golf', kind: 'custom', enabled: true, title: { en: 'Golf' }, body: {}, imageAssetId: null, items: [], links: [] },
      ],
      promotions: [
        { id: 'happy', enabled: true, title: { en: 'Happy hour', de: 'Happy Hour' }, body: { en: 'Two for one' }, imageAssetId: photo.id, startDate: null, endDate: null, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '17:00', endTime: '19:00' },
        { id: 'old', enabled: true, title: { en: 'Summer' }, body: {}, imageAssetId: null, startDate: '2020-06-01', endDate: '2020-08-31', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '00:00', endTime: '00:00' },
        { id: 'off', enabled: false, title: { en: 'Hidden' }, body: {}, imageAssetId: null, startDate: null, endDate: null, daysOfWeek: [1], startTime: '00:00', endTime: '00:00' },
      ],
      intro: { mode: 'music', videoAssetId: clip.id, musicAssetId: music.id, volumePercent: 25, maxSeconds: 90 },
      opening: { enabled: true, tagline: { en: 'Hotel & Spa', fr: 'not offered' }, seconds: 5 },
      cast: { enabled: true },
      returning: { enabled: true, title: {}, message: { en: 'Lovely to see you again.', fr: 'not offered' } },
      seasons: [
        { id: 'xmas', enabled: true, title: { en: "Season's greetings" }, message: { en: 'A warm and peaceful Christmas.' }, photoAssetId: photo.id, startDate: '2026-12-20', endDate: '2099-12-26' },
        { id: 'old', enabled: true, title: { en: 'Summer' }, message: {}, photoAssetId: null, startDate: '2020-06-01', endDate: '2020-08-31' },
        { id: 'off', enabled: false, title: { en: 'Easter' }, message: {}, photoAssetId: null, startDate: '2099-04-01', endDate: '2099-04-10' },
      ],
    });
    changed.length = 0;
    const saved = (await api().put(welcomeUrl()).set(auth(token)).send(full).expect(200)).body as WelcomeScreen;
    expect(saved.settings).toEqual(full);
    expect(saved.updatedBy).toBe(ADMIN.email);
    expect(Object.keys(saved.assets).sort()).toEqual([photo.id, clip.id, music.id].sort());
    expect(saved.assets[music.id]).toMatchObject({ kind: 'audio', name: 'lounge', url: music.url });
    expect(changed).toContainEqual({ hotelId: hotel.id });

    const w = (await tvConfig()).welcome!;
    expect(w.showOn).toBe('new_guest');
    expect(w.photoUrl).toBe(photo.url);
    expect(w.wifi).toEqual({ ssid: 'Guest;Net', password: 'pa:ss', security: 'WPA', showQr: true, qrPayload: 'WIFI:T:WPA;S:Guest\\;Net;P:pa\\:ss;;' });
    expect(w.weather).toEqual({ unit: 'celsius', locationName: 'Tirana' });
    expect(w.checkOutTime).toBe('11:00');
    expect(w.breakfast).toEqual({ startTime: '07:00', endTime: '10:30', note: { en: 'Restaurant, ground floor', de: 'Restaurant, Erdgeschoss' } });
    expect(w.reception).toEqual({ phone: '+355 4 222 3333', extension: '9', callButton: true });
    expect(w.lunch).toBeNull();
    expect(w.dinner).toEqual({ startTime: '19:00', endTime: '22:00', note: { en: 'Terrace' } });
    expect(w.alarm).toEqual({ soundUrl: music.url, volumePercent: 40, snoozeMinutes: 5, ringMinutes: 15 });
    expect(w.streaming).toEqual({ apps: DEFAULT_WELCOME_SETTINGS.streaming.apps, showOtherApps: true, hiddenPackages: [] });
    expect(w.tiles.map((t) => t.id)).toEqual(['hotel_info', 'dining', 'golf']);
    expect(w.tiles[0]!.title).toEqual({ en: 'Hotel info', de: 'Hotelinfo' });
    expect(w.tiles[1]).toMatchObject({ title: { en: 'Room service', de: 'Room service' }, imageUrl: photo.url, items: [{ name: { en: 'Club sandwich', de: 'Club-Sandwich' }, description: {}, price: '€12' }] });
    expect(w.promotions.map((p) => p.id)).toEqual(['happy']);
    expect(w.promotions[0]).toMatchObject({ imageUrl: photo.url, startTime: '17:00', endTime: '19:00' });
    expect(w.intro).toEqual({ mode: 'music', url: music.url, volumePercent: 25, maxSeconds: 90 });
    expect(w.languages).toEqual(['en', 'de']);
    expect(w.languageSwitcher).toBe(true);
    expect(Object.keys(w.labels)).toEqual(['en', 'de']);
    expect(w.labels.de!.checkOut).toBe('Check-out');
    expect(w.labels.de!.castToTv).toBe('Auf diesen Fernseher streamen');
    expect(w.tiles[1]!.links).toEqual([{ id: 'book', label: { en: 'Book a table' }, url: 'https://hotel.example/book' }]);
    expect(w.tiles[0]!.links).toEqual([]);
    expect(w.opening).toEqual({ tagline: { en: 'Hotel & Spa' }, seconds: 5 });
    expect(w.cast).toBe(true);
    expect(w.returning).toEqual({ title: {}, message: { en: 'Lovely to see you again.' } });
    expect(w.labels.de!.welcomeBack).toBe('Willkommen zurück');
    expect(w.seasons).toEqual([
      { id: 'xmas', title: { en: "Season's greetings" }, message: { en: 'A warm and peaceful Christmas.' }, photoUrl: photo.url, startDate: '2026-12-20', endDate: '2099-12-26' },
    ]);
  });

  it('keeps settings saved before QR codes, the opening screen and casting', async () => {
    const { opening: _o, cast: _c, returning: _r, seasons: _s, ...older } = settings({ tiles: [{ id: 'golf', kind: 'custom', enabled: true, title: { en: 'Golf' }, body: {}, imageAssetId: null, items: [], links: [] }] });
    const body = { ...older, tiles: older.tiles.map(({ links: _l, ...t }) => t) };
    const saved = (await api().put(welcomeUrl()).set(auth(token)).send(body).expect(200)).body as WelcomeScreen;
    expect(saved.settings.opening).toEqual(DEFAULT_WELCOME_SETTINGS.opening);
    expect(saved.settings.cast).toEqual({ enabled: false });
    expect(saved.settings.tiles[0]!.links).toEqual([]);
    const w = (await tvConfig()).welcome!;
    expect(w.opening).toBeNull();
    expect(w.cast).toBe(false);
    expect(saved.settings.returning).toEqual(DEFAULT_WELCOME_SETTINGS.returning);
    expect(saved.settings.seasons).toEqual([]);
    expect(w.returning).toBeNull();
    expect(w.seasons).toEqual([]);
  });

  it('leaves out what is switched off', async () => {
    const s = settings({
      wifi: { ...DEFAULT_WELCOME_SETTINGS.wifi, enabled: false },
      checkOut: { enabled: false },
      reception: { ...DEFAULT_WELCOME_SETTINGS.reception, enabled: false },
      languageSwitcher: { enabled: false },
      tiles: [],
      intro: { ...DEFAULT_WELCOME_SETTINGS.intro, mode: 'video', videoAssetId: clip.id },
    });
    await api().put(welcomeUrl()).set(auth(token)).send(s).expect(200);
    const w = (await tvConfig()).welcome!;
    expect(w).toMatchObject({ wifi: null, checkOutTime: null, reception: null, weather: null, breakfast: null, languageSwitcher: false, tiles: [], photoUrl: null });
    expect(w.intro).toMatchObject({ mode: 'video', url: clip.url });
  });

  it('keeps media files in use from being deleted', async () => {
    const res = await api().delete(`/api/v1/media/assets/${clip.id}`).set(auth(token));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('welcome screen of Hotel Welcome');
  });

  it('needs hotels.update to change and hides other hotels', async () => {
    const email = 'welcome-viewer@hotel.test';
    const password = 'Welcome-Viewer-2026!';
    const roles = (await api().get('/api/v1/roles').set(auth(token)).expect(200)).body.data as { id: string; name: string; permissions: string[] }[];
    const viewer = roles.find((r) => r.permissions.includes('hotels.read') && !r.permissions.includes('hotels.update'))!;
    await api().post('/api/v1/users').set(auth(token)).send({ fullName: 'Viewer', email, password, roleIds: [viewer.id], allHotels: false, hotelIds: [hotel.id], mustChangePassword: false }).expect(201);
    const t = (await login(app, email, password)).accessToken;
    await api().get(welcomeUrl()).set(auth(t)).expect(200);
    await api().put(welcomeUrl()).set(auth(t)).send(settings()).expect(403);
    const other = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'WELCOME-2', name: 'Other', timezone: 'UTC' }).expect(201)).body as Hotel;
    await api().get(`/api/v1/hotels/${other.id}/welcome`).set(auth(t)).expect(404);
  });

  it('records the change in the audit log', async () => {
    const logs = (await api().get('/api/v1/audit-logs?action=welcome.update').set(auth(token)).expect(200)).body as Paginated<{ action: string; entityId: string }>;
    expect(logs.data.length).toBeGreaterThan(0);
    expect(logs.data[0]).toMatchObject({ action: 'welcome.update', entityId: hotel.id });
  });
});

describe('weather', () => {
  const place = { enabled: true, latitude: 41.3275, longitude: 19.8187, locationName: 'Tirana', unit: 'celsius' as const };

  it('answers 204 to TVs of a hotel without weather', async () => {
    await api().put(welcomeUrl()).set(auth(token)).send(settings()).expect(200);
    await api().get('/api/v1/device/weather').set(deviceAuth(tv)).expect(204);
  });

  it('asks Open-Meteo once per half hour and serves the TV from the cache', async () => {
    await api().put(welcomeUrl()).set(auth(token)).send(settings({ weather: place })).expect(200);
    const calls: URL[] = [];
    mockOpenMeteo((url) => {
      calls.push(url);
      return forecast();
    });
    const first = (await api().get('/api/v1/device/weather').set(deviceAuth(tv)).expect(200)).body;
    expect(first).toEqual({ temperature: 19, high: 21, low: 10, unit: 'celsius', condition: 'partly_cloudy', isDay: true, observedAt: new Date(1_764_428_400_000).toISOString() });
    await api().get('/api/v1/device/weather').set(deviceAuth(tv)).expect(200);
    await api().get('/api/v1/welcome/weather?latitude=41.3275&longitude=19.8187&unit=celsius').set(auth(token)).expect(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.pathname).toBe('/v1/forecast');
    expect(calls[0]!.searchParams.get('latitude')).toBe('41.3275');
    expect(calls[0]!.searchParams.get('temperature_unit')).toBe('celsius');
  });

  it('keeps showing the last report when Open-Meteo is down, else 503', async () => {
    let down = false;
    mockOpenMeteo(() => (down ? new Error('offline') : forecast(5, 61)));
    expect((await api().get('/api/v1/welcome/weather?latitude=40&longitude=20&unit=fahrenheit').set(auth(token)).expect(200)).body).toMatchObject({ temperature: 5, condition: 'rain', unit: 'fahrenheit' });
    down = true;
    // Past the cache, the last good report stands in (asked of a service whose clock moved on).
    const service = new WeatherService();
    down = false;
    await service.current(40, 20, 'fahrenheit');
    down = true;
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 31 * 60_000);
    expect((await service.current(40, 20, 'fahrenheit')).temperature).toBe(5);
    vi.spyOn(Date, 'now').mockReturnValue(now + 7 * 60 * 60_000);
    await expect(service.current(40, 20, 'fahrenheit')).rejects.toMatchObject({ status: 503 });
    vi.mocked(Date.now).mockRestore();
    const never = await api().get('/api/v1/welcome/weather?latitude=10&longitude=10').set(auth(token));
    expect(never.status).toBe(503);
    expect(never.body.error.code).toBe('WEATHER_UNAVAILABLE');
  });

  it('finds places by name', async () => {
    mockOpenMeteo((url) => {
      expect(url.pathname).toBe('/v1/search');
      expect(url.searchParams.get('name')).toBe('Tirana');
      return { results: [{ name: 'Tirana', latitude: 41.3275, longitude: 19.8187, country: 'Albania', admin1: 'Tirana', timezone: 'Europe/Tirane' }, { name: 'broken' }] };
    });
    const res = await api().get('/api/v1/welcome/geocode?q=Tirana').set(auth(token)).expect(200);
    expect(res.body).toEqual([{ name: 'Tirana', label: 'Tirana, Albania', latitude: 41.3275, longitude: 19.8187, timezone: 'Europe/Tirane' }]);
    await api().get('/api/v1/welcome/geocode?q=T').set(auth(token)).expect(422);
  });
});

describe('call reception', () => {
  it('raises one alert per open request, with the room and guest', async () => {
    const roomId = ((await api().post(`/api/v1/hotels/${hotel.id}/rooms`).set(auth(token)).send({ number: '204', floor: '2' }).expect(201)).body as { id: string }).id;
    await api().patch(`/api/v1/devices/${tv.deviceId}`).set(auth(token)).send({ roomId }).expect(200);
    await api().post(`/api/v1/hotels/${hotel.id}/rooms/${roomId}/check-in`).set(auth(token)).send({ guestName: 'Anna Müller', language: 'de' }).expect(200);
    const stayId = (await tvConfig()).guest?.stayId;
    expect(stayId).toMatch(/^[0-9a-f-]{36}$/);

    await api().put(welcomeUrl()).set(auth(token)).send(settings({ reception: { enabled: true, phone: '', extension: '', callButton: false } })).expect(200);
    await api().post('/api/v1/device/reception-call').set(deviceAuth(tv)).expect(409);

    await api().put(welcomeUrl()).set(auth(token)).send(settings()).expect(200);
    expect((await api().post('/api/v1/device/reception-call').set(deviceAuth(tv)).expect(200)).body).toEqual({ status: 'requested' });
    expect((await api().post('/api/v1/device/reception-call').set(deviceAuth(tv)).expect(200)).body).toEqual({ status: 'pending' });
    const alerts = (await api().get(`/api/v1/alerts?hotelId=${hotel.id}`).set(auth(token)).expect(200)).body as Paginated<Alert>;
    const calls = alerts.data.filter((a) => a.type === 'guest_call_request');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ severity: 'warning', message: 'Room 204 asks reception to call (Anna Müller)' });

    await api().post(`/api/v1/alerts/${calls[0]!.id}/resolve`).set(auth(token)).expect(200);
    expect((await api().post('/api/v1/device/reception-call').set(deviceAuth(tv)).expect(200)).body).toEqual({ status: 'requested' });
  });
});

describe('web welcome page for Samsung and LG TVs', () => {
  const pageUrl = () => `${welcomeUrl()}/web-page`;

  it('shows the welcome screen at a secret link, with the guest of a room', async () => {
    await api().put(welcomeUrl()).set(auth(token)).send(settings({ photoAssetId: photo.id, showRoomNumber: true, wifi: { enabled: true, showQr: true, security: 'WPA' } })).expect(200);
    expect(((await api().get(welcomeUrl()).set(auth(token)).expect(200)).body as WelcomeScreen).webPageKey).toBeNull();
    await api().get('/tv/no-such-key-0000000000').expect(404);

    const { key } = (await api().post(pageUrl()).set(auth(token)).expect(200)).body as { key: string };
    expect(key).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(((await api().get(welcomeUrl()).set(auth(token)).expect(200)).body as WelcomeScreen).webPageKey).toBe(key);

    const page = await api().get(`/tv/${key}`).expect(200).expect('Content-Type', /html/);
    expect(page.headers['cache-control']).toBe('no-store');
    const nonce = /script-src 'nonce-([^']+)'/.exec(page.headers['content-security-policy'] as string)?.[1];
    expect(page.text).toContain(`<script nonce="${nonce}">`);
    expect(page.text).toContain('Welcome to Hotel Welcome');
    expect(page.text).toContain(photo.url);
    expect(page.text).toContain('Guest;Net');
    expect(page.text).toContain('<svg');
    expect(page.text).toContain('11:00');
    expect(page.text).not.toContain('class="name"');

    const roomId = ((await api().post(`/api/v1/hotels/${hotel.id}/rooms`).set(auth(token)).send({ number: '305', floor: '3' }).expect(201)).body as { id: string }).id;
    await api().post(`/api/v1/hotels/${hotel.id}/rooms/${roomId}/check-in`).set(auth(token)).send({ guestName: 'Jo <b>Smith</b>', language: 'de' }).expect(200);
    const guest = await api().get(`/tv/${key}?room=305`).expect(200);
    expect(guest.text).toContain('Jo &lt;b&gt;Smith&lt;/b&gt;');
    expect(guest.text).toContain('Willkommen im Hotel Welcome');
    expect(guest.text).toContain('lang="de"');
    expect(guest.text).toContain('305');
    expect((await api().get(`/tv/${key}?room=305&lang=en`).expect(200)).text).toContain('Welcome to Hotel Welcome');
    // An unknown room shows the page without a guest.
    expect((await api().get(`/tv/${key}?room=999`).expect(200)).text).not.toContain('Smith');
  });

  it('stops the old link when renewed or switched off', async () => {
    const first = ((await api().post(pageUrl()).set(auth(token)).expect(200)).body as { key: string }).key;
    const second = ((await api().post(pageUrl()).set(auth(token)).expect(200)).body as { key: string }).key;
    expect(second).not.toBe(first);
    await api().get(`/tv/${first}`).expect(404);
    await api().get(`/tv/${second}`).expect(200);
    expect((await api().delete(pageUrl()).set(auth(token)).expect(200)).body).toEqual({ key: null });
    await api().get(`/tv/${second}`).expect(404);
  });

  it('shows the name and message while the welcome screen is off', async () => {
    const { key } = (await api().post(pageUrl()).set(auth(token)).expect(200)).body as { key: string };
    await api().put(welcomeUrl()).set(auth(token)).send({ ...settings(), enabled: false }).expect(200);
    const page = await api().get(`/tv/${key}`).expect(200);
    expect(page.text).toContain('Welcome to Hotel Welcome');
    expect(page.text).not.toContain('Guest;Net');
  });
});
