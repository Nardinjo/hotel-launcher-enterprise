import { existsSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  activeSchedule,
  inWindow,
  localClock,
  type DeviceConfig,
  type DeviceRegistrationResponse,
  type Hotel,
  type MediaAsset,
  type MediaSchedule,
  type MediaScheduleInput,
  type Playlist,
} from '@hle/shared';
import { db } from '../src/database/knex.js';
import { eventBus } from '../src/realtime/event-bus.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotelA: Hotel;
let hotelB: Hotel;
let lobbyTv: DeviceRegistrationResponse;
let roomTv: DeviceRegistrationResponse;
const api = () => request(app);
const fixture = (name: string) => path.join(import.meta.dirname, 'fixtures', name);
const mediaFile = (url: string) => path.join(process.env.MEDIA_DIR!, url.replace('/media/', ''));
const deviceAuth = (tv: DeviceRegistrationResponse) => ({ Authorization: `Device ${tv.deviceId}:${tv.deviceSecret}` });
const tvConfig = async (tv: DeviceRegistrationResponse) => (await api().get('/api/v1/device/config').set(deviceAuth(tv)).expect(200)).body as DeviceConfig;
const changed: { hotelId?: string; deviceId?: string }[] = [];
const off = eventBus.on('device.config_changed', (e) => changed.push(e));

const uploadFile = (file: string | Buffer, filename: string, contentType: string, as = token) =>
  api().post('/api/v1/media/assets').set(auth(as)).attach('file', file, { filename, contentType });

const schedule = (over: Partial<MediaScheduleInput> = {}): MediaScheduleInput => ({
  name: 'Lobby loop',
  hotelId: hotelA.id,
  playlistId: '',
  placement: 'signage',
  tags: ['lobby'],
  startDate: null,
  endDate: null,
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  startTime: '00:00',
  endTime: '00:00',
  idleMinutes: 5,
  priority: 0,
  enabled: true,
  ...over,
});

async function enroll(hotel: Hotel, hardwareId: string) {
  const code = (await api().post(`/api/v1/hotels/${hotel.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  return (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId }).expect(201)).body as DeviceRegistrationResponse;
}

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotelA = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'MEDIA-A', name: 'Media Hotel A', timezone: 'Africa/Tripoli' }).expect(201)).body as Hotel;
  hotelB = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'MEDIA-B', name: 'Media Hotel B', timezone: 'UTC' }).expect(201)).body as Hotel;
  lobbyTv = await enroll(hotelA, 'media-tv-lobby-01');
  roomTv = await enroll(hotelA, 'media-tv-room-001');
  await api().put(`/api/v1/devices/${lobbyTv.deviceId}/tags`).set(auth(token)).send({ tags: ['lobby'] }).expect(200);
});

afterAll(() => off());

describe('schedule windows', () => {
  const at = (date: string, day: number, hhmm: string) => ({ date, day, minute: Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) });
  const w = { startDate: null, endDate: null, daysOfWeek: [5], startTime: '22:00', endTime: '02:00' };

  it('covers overnight, all-day and dated windows', () => {
    // Friday 22:00 to Saturday 02:00.
    expect(inWindow(w, at('2026-11-27', 5, '23:30'))).toBe(true);
    expect(inWindow(w, at('2026-11-28', 6, '01:59'))).toBe(true);
    expect(inWindow(w, at('2026-11-28', 6, '02:00'))).toBe(false);
    expect(inWindow(w, at('2026-11-27', 5, '01:00'))).toBe(false);
    const day = { ...w, daysOfWeek: [1, 2], startTime: '08:00', endTime: '08:00', startDate: '2026-12-01', endDate: '2026-12-08' };
    expect(inWindow(day, at('2026-12-01', 2, '03:00'))).toBe(true);
    expect(inWindow(day, at('2026-12-09', 3, '03:00'))).toBe(false);
    expect(inWindow(day, at('2026-11-30', 1, '12:00'))).toBe(false);
    // The night of the last date still runs past midnight.
    expect(inWindow({ ...w, endDate: '2026-11-27' }, at('2026-11-28', 6, '01:00'))).toBe(true);
  });

  it('picks the highest priority, then the newest', () => {
    const base = { startDate: null, endDate: null, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '00:00', endTime: '00:00', placement: 'signage' as const };
    const list = [
      { ...base, id: 'a', priority: 0 },
      { ...base, id: 'b', priority: 5, startDate: '2026-01-01' },
      { ...base, id: 'c', priority: 5, startDate: '2026-06-01' },
      { ...base, id: 'd', priority: 9, enabled: false },
      { ...base, id: 'e', priority: 9, placement: 'screensaver' as const },
    ];
    expect(activeSchedule(list, 'signage', at('2026-11-28', 6, '12:00'))?.id).toBe('c');
    expect(activeSchedule(list, 'screensaver', at('2026-11-28', 6, '12:00'))?.id).toBe('e');
    expect(activeSchedule([], 'signage', at('2026-11-28', 6, '12:00'))).toBeNull();
  });

  it('reads the hotel clock', () => {
    expect(localClock('Africa/Tripoli', new Date('2026-11-28T22:30:00Z'))).toEqual({ date: '2026-11-29', day: 0, minute: 30 });
  });
});

describe('media library', () => {
  let image: MediaAsset;
  let video: MediaAsset;
  let playlist: Playlist;
  let lobby: MediaSchedule;

  it('stores images sized for TVs and videos as uploaded', async () => {
    const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 10, g: 80, b: 160 } } }).png().toBuffer();
    image = (await uploadFile(big, 'Spa_offer.png', 'image/png').expect(201)).body as MediaAsset;
    expect(image).toMatchObject({ name: 'Spa offer', kind: 'image', mimeType: 'image/jpeg', width: 1620, height: 1080, durationSeconds: null, playlistCount: 0, uploadedBy: ADMIN.email });
    expect(existsSync(mediaFile(image.url))).toBe(true);
    expect((await sharp(mediaFile(image.thumbnailUrl!)).metadata()).width).toBe(320);

    video = (await uploadFile(fixture('clip.mp4'), 'welcome.mp4', 'video/mp4').expect(201)).body as MediaAsset;
    expect(video).toMatchObject({ name: 'welcome', kind: 'video', mimeType: 'video/mp4', width: 320, height: 180, durationSeconds: 2.5, thumbnailUrl: null });
    const late = (await uploadFile(fixture('clip-moov-at-end.mp4'), 'late.mp4', 'video/mp4').expect(201)).body as MediaAsset;
    expect(late.durationSeconds).toBe(2.5);
    const webm = (await api().post('/api/v1/media/assets').set(auth(token)).field('name', 'Pool at night').attach('file', fixture('clip.webm'), { filename: 'pool.webm', contentType: 'video/webm' }).expect(201)).body as MediaAsset;
    expect(webm).toMatchObject({ name: 'Pool at night', mimeType: 'video/webm', durationSeconds: 1.5, width: 320 });

    // Videos are served with range requests, as TV players ask for them.
    const part = await api().get(video.url).set('Range', 'bytes=0-99').expect(206);
    expect(part.body.length).toBe(100);

    const fake = await uploadFile(Buffer.from('not a video at all'), 'x.mp4', 'video/mp4');
    expect(fake.status).toBe(422);
    expect(fake.body.error.details[0].message).toBe('The file is not an MP4 or WebM video');
    expect((await uploadFile(Buffer.from('GIF89a'), 'x.gif', 'image/gif')).status).toBe(415);
    expect((await uploadFile(Buffer.from('nope'), 'x.png', 'image/png')).status).toBe(422);
    expect(existsSync(path.join(process.env.MEDIA_DIR!, '.incoming')) && (await import('node:fs')).readdirSync(path.join(process.env.MEDIA_DIR!, '.incoming')).length).toBe(0);

    const videos = (await api().get('/api/v1/media/assets?kind=video').set(auth(token)).expect(200)).body as MediaAsset[];
    expect(videos.map((v) => v.name).sort()).toEqual(['Pool at night', 'late', 'welcome']);
    expect(((await api().get('/api/v1/media/assets?search=SPA').set(auth(token)).expect(200)).body as MediaAsset[]).map((a) => a.id)).toEqual([image.id]);
    const renamed = (await api().patch(`/api/v1/media/assets/${late.id}`).set(auth(token)).send({ name: 'Welcome (copy)' }).expect(200)).body as MediaAsset;
    expect(renamed.name).toBe('Welcome (copy)');
    await api().delete(`/api/v1/media/assets/${late.id}`).set(auth(token)).expect(204);
    // The same video is still in the library, so its file stays.
    expect(existsSync(mediaFile(video.url))).toBe(true);
  });

  it('builds playlists', async () => {
    const bad = await api().post('/api/v1/media/playlists').set(auth(token)).send({ name: 'Short', items: [{ assetId: image.id, durationSeconds: 1 }] });
    expect(bad.status).toBe(422);
    expect((await api().post('/api/v1/media/playlists').set(auth(token)).send({ name: 'Gone', items: [{ assetId: '00000000-0000-4000-8000-000000000000', durationSeconds: 10 }] })).status).toBe(422);
    playlist = (await api().post('/api/v1/media/playlists').set(auth(token)).send({ name: 'Lobby', items: [{ assetId: image.id, durationSeconds: 8 }, { assetId: video.id, durationSeconds: 10 }] }).expect(201)).body as Playlist;
    expect(playlist.items.map((i) => [i.asset.name, i.durationSeconds])).toEqual([['Spa offer', 8], ['welcome', 10]]);
    expect(playlist.totalSeconds).toBe(11);
    expect((await api().post('/api/v1/media/playlists').set(auth(token)).send({ name: 'Lobby', items: [] })).status).toBe(409);

    const inUse = await api().delete(`/api/v1/media/assets/${image.id}`).set(auth(token));
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.message).toBe('Spa offer is in the playlist Lobby. Remove it there first.');
    expect(((await api().get(`/api/v1/media/assets/${image.id}`).set(auth(token)).expect(200)).body as MediaAsset).playlistCount).toBe(1);
  });

  it('schedules playlists on tagged TVs', async () => {
    expect((await tvConfig(lobbyTv)).media).toEqual([]);
    changed.length = 0;
    const invalid = [
      { endDate: '2026-01-01', startDate: '2026-02-01' },
      { daysOfWeek: [] },
      { startTime: '25:00' },
      { tags: ['Not a tag!'] },
      { placement: 'banner' },
    ];
    for (const over of invalid) expect((await api().post('/api/v1/media/schedules').set(auth(token)).send({ ...schedule({ playlistId: playlist.id }), ...over })).status).toBe(422);

    lobby = (await api().post('/api/v1/media/schedules').set(auth(token)).send(schedule({ playlistId: playlist.id, priority: 3 })).expect(201)).body as MediaSchedule;
    expect(lobby).toMatchObject({ hotelName: 'Media Hotel A', hotelTimezone: 'Africa/Tripoli', playlistName: 'Lobby', deviceCount: 1, tags: ['lobby'] });
    expect(changed).toContainEqual({ hotelId: hotelA.id });

    const media = (await tvConfig(lobbyTv)).media;
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({ id: lobby.id, placement: 'signage', priority: 3, startTime: '00:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6] });
    expect(media[0]!.items).toEqual([
      { assetId: image.id, kind: 'image', url: image.url, sha256: image.sha256, sizeBytes: image.sizeBytes, durationSeconds: 8 },
      { assetId: video.id, kind: 'video', url: video.url, sha256: video.sha256, sizeBytes: video.sizeBytes, durationSeconds: 2.5 },
    ]);
    expect((await tvConfig(roomTv)).media).toEqual([]);

    // A screensaver for every TV, and schedules that do not reach TVs.
    const saver = (await api().post('/api/v1/media/schedules').set(auth(token)).send(schedule({ name: 'Rooms', playlistId: playlist.id, placement: 'screensaver', tags: [], idleMinutes: 10 })).expect(201)).body as MediaSchedule;
    expect(saver.deviceCount).toBe(2);
    await api().post('/api/v1/media/schedules').set(auth(token)).send(schedule({ name: 'Past', playlistId: playlist.id, tags: [], startDate: '2020-01-01', endDate: '2020-01-31' })).expect(201);
    await api().post('/api/v1/media/schedules').set(auth(token)).send(schedule({ name: 'Off', playlistId: playlist.id, tags: [], enabled: false })).expect(201);
    expect((await tvConfig(roomTv)).media.map((m) => [m.id, m.placement, m.idleMinutes])).toEqual([[saver.id, 'screensaver', 10]]);

    // Tagging a TV tells it to reload.
    changed.length = 0;
    await api().put(`/api/v1/devices/${roomTv.deviceId}/tags`).set(auth(token)).send({ tags: ['lobby'] }).expect(200);
    expect(changed).toContainEqual({ deviceId: roomTv.deviceId });
    expect((await tvConfig(roomTv)).media).toHaveLength(2);

    // Editing a playlist reaches the TVs that play it.
    changed.length = 0;
    await api().put(`/api/v1/media/playlists/${playlist.id}`).set(auth(token)).send({ name: 'Lobby', items: [{ assetId: video.id, durationSeconds: 10 }] }).expect(200);
    expect(changed).toContainEqual({ hotelId: hotelA.id });
    expect((await tvConfig(lobbyTv)).media.find((m) => m.id === lobby.id)!.items.map((i) => i.assetId)).toEqual([video.id]);

    const list = (await api().get(`/api/v1/media/schedules?hotelId=${hotelA.id}`).set(auth(token)).expect(200)).body as MediaSchedule[];
    expect(list.map((s) => s.name)).toEqual(['Lobby loop', 'Off', 'Past', 'Rooms']);
    expect(((await api().get('/api/v1/media/playlists').set(auth(token)).expect(200)).body as Playlist[])[0]!.scheduleCount).toBe(4);
    const blocked = await api().delete(`/api/v1/media/playlists/${playlist.id}`).set(auth(token));
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toBe('Lobby is scheduled in Media Hotel A. Delete those schedules first.');
  });

  it('keeps schedules to the hotels staff manage', async () => {
    const roles = (await api().get('/api/v1/roles').set(auth(token))).body.data as { id: string; key: string }[];
    const role = (key: string) => roles.find((r) => r.key === key)!.id;
    await api().post('/api/v1/users').set(auth(token))
      .send({ email: 'media-b@hotel.test', fullName: 'Hotel B admin', password: 'Strong-Password-9', roleIds: [role('hotel_admin')], mustChangePassword: false, allHotels: false, hotelIds: [hotelB.id] })
      .expect(201);
    await api().post('/api/v1/users').set(auth(token))
      .send({ email: 'media-desk@hotel.test', fullName: 'Desk', password: 'Strong-Password-9', roleIds: [role('front_desk')], mustChangePassword: false, allHotels: true, hotelIds: [] })
      .expect(201);
    const b = (await login(app, 'media-b@hotel.test', 'Strong-Password-9')).accessToken;
    const desk = (await login(app, 'media-desk@hotel.test', 'Strong-Password-9')).accessToken;

    expect((await api().get('/api/v1/media/assets').set(auth(desk))).status).toBe(403);
    // The library is shared; schedules are per hotel.
    expect(((await api().get('/api/v1/media/assets').set(auth(b)).expect(200)).body as MediaAsset[]).length).toBeGreaterThan(0);
    expect((await api().get('/api/v1/media/schedules').set(auth(b)).expect(200)).body).toEqual([]);
    expect((await api().get(`/api/v1/media/schedules/${lobby.id}`).set(auth(b))).status).toBe(404);
    expect((await api().delete(`/api/v1/media/schedules/${lobby.id}`).set(auth(b))).status).toBe(404);
    expect((await api().post('/api/v1/media/schedules').set(auth(b)).send(schedule({ playlistId: playlist.id }))).status).toBe(422);
    const mine = (await api().post('/api/v1/media/schedules').set(auth(b)).send(schedule({ name: 'B lobby', hotelId: hotelB.id, playlistId: playlist.id })).expect(201)).body as MediaSchedule;
    expect(mine.deviceCount).toBe(0);
    // Hotel A plays this playlist, so a Hotel B admin cannot change it.
    const edit = await api().put(`/api/v1/media/playlists/${playlist.id}`).set(auth(b)).send({ name: 'Mine now', items: [] });
    expect(edit.status).toBe(403);
    expect(((await api().get('/api/v1/media/playlists').set(auth(b)).expect(200)).body as Playlist[])[0]!.scheduleCount).toBe(1);
    expect((await api().put(`/api/v1/media/schedules/${mine.id}`).set(auth(b)).send(schedule({ name: 'Moved', hotelId: hotelA.id, playlistId: playlist.id }))).status).toBe(422);
  });

  it('removes schedules, playlists and unused files', async () => {
    const all = (await api().get('/api/v1/media/schedules').set(auth(token)).expect(200)).body as MediaSchedule[];
    for (const s of all) await api().delete(`/api/v1/media/schedules/${s.id}`).set(auth(token)).expect(204);
    expect((await tvConfig(lobbyTv)).media).toEqual([]);
    await api().delete(`/api/v1/media/playlists/${playlist.id}`).set(auth(token)).expect(204);
    await api().delete(`/api/v1/media/assets/${image.id}`).set(auth(token)).expect(204);
    expect(existsSync(mediaFile(image.url))).toBe(false);
    expect(existsSync(mediaFile(image.thumbnailUrl!))).toBe(false);

    const actions = (await db('audit_logs').whereIn('action', ['media.upload', 'media.rename', 'media.delete', 'playlist.create', 'playlist.update', 'playlist.delete', 'media_schedule.create', 'media_schedule.delete']).distinct('action')) as { action: string }[];
    expect(actions.map((a) => a.action).sort()).toEqual(['media.delete', 'media.rename', 'media.upload', 'media_schedule.create', 'media_schedule.delete', 'playlist.create', 'playlist.delete', 'playlist.update']);
  });
});
