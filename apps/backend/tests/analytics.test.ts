import request from 'supertest';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import { addDays, localClock, type AnalyticsReport, type DeviceRegistrationResponse, type Hotel, type Room, type UsageEventInput } from '@hle/shared';
import { db } from '../src/database/knex.js';
import { analyticsService, occupiedNights, splitByHour } from '../src/services/analytics.service.js';
import { localDate, zonedStartOfDay } from '../src/utils/time.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
let hotelB: Hotel;
const rooms: Record<string, Room> = {};
const tvs: Record<string, DeviceRegistrationResponse> = {};
const api = () => request(app);
const deviceAuth = (tv: DeviceRegistrationResponse) => ({ Authorization: `Device ${tv.deviceId}:${tv.deviceSecret}` });
const upload = (tv: DeviceRegistrationResponse, events: UsageEventInput[]) => api().post('/api/v1/device/usage').set(deviceAuth(tv)).send({ events });

const HOUR = 3_600_000;
const TZ = 'Europe/Rome';
/** Two days ago, 20 minutes before a full hour (Rome is a whole number of hours from UTC). */
const sessionStart = Math.floor((Date.now() - 2 * 24 * HOUR) / HOUR) * HOUR - 20 * 60_000;
const sessionDate = localDate(TZ, new Date(sessionStart));
const sessionHour = Math.floor(localClock(TZ, new Date(sessionStart)).minute / 60);
const today = localDate(TZ);

const channel = (id: string, subject: string, label: string, startMs: number, seconds: number): UsageEventInput => ({
  id, kind: 'channel', subject, label, startedAt: new Date(startMs).toISOString(), seconds,
});
const app_ = (id: string, subject: string, label: string, startMs: number): UsageEventInput => ({
  id, kind: 'app', subject, label, startedAt: new Date(startMs).toISOString(), seconds: 0,
});

async function enroll(h: Hotel, hardwareId: string, roomId: string | null) {
  const code = (await api().post(`/api/v1/hotels/${h.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  const tv = (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId }).expect(201)).body as DeviceRegistrationResponse;
  await api().patch(`/api/v1/devices/${tv.deviceId}`).set(auth(token)).send({ roomId }).expect(200);
  return tv;
}

const report = async (query: Record<string, string>) => (await api().get('/api/v1/analytics').query(query).set(auth(token)).expect(200)).body as AnalyticsReport;

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotel = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'ANA-A', name: 'Analytics Hotel', timezone: TZ }).expect(201)).body as Hotel;
  hotelB = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'ANA-B', name: 'Quiet Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  for (const number of ['101', '102', '103', '104']) {
    rooms[number] = (await api().post(`/api/v1/hotels/${hotel.id}/rooms`).set(auth(token)).send({ number, floor: '1' }).expect(201)).body as Room;
  }
  tvs['101'] = await enroll(hotel, 'ana-tv-101-0001', rooms['101']!.id);
  tvs['102'] = await enroll(hotel, 'ana-tv-102-0001', rooms['102']!.id);
  await api().post(`/api/v1/hotels/${hotel.id}/rooms/${rooms['101']!.id}/check-in`).set(auth(token)).send({ guestName: 'Marco Bianchi' }).expect(200);
});

describe('usage time buckets', () => {
  it('cuts a session at each hour of the hotel clock', () => {
    const start = Date.parse('2026-11-20T20:40:00Z'); // 21:40 in Rome
    expect(splitByHour(start, 90 * 60, 'Europe/Rome').map((s) => [s.date, s.hour, s.seconds])).toEqual([
      ['2026-11-20', 21, 1200],
      ['2026-11-20', 22, 3600],
      ['2026-11-20', 23, 600],
    ]);
  });

  it('follows half-hour time zones and midnight', () => {
    const start = Date.parse('2026-11-20T18:00:00Z'); // 23:30 in Kolkata
    expect(splitByHour(start, 3600, 'Asia/Kolkata').map((s) => [s.date, s.hour, s.seconds])).toEqual([
      ['2026-11-20', 23, 1800],
      ['2026-11-21', 0, 1800],
    ]);
    expect(splitByHour(start, 0, 'Asia/Kolkata')).toHaveLength(1);
  });

  it('finds where a hotel day begins', () => {
    expect(zonedStartOfDay('Europe/Rome', '2026-11-20')).toBe('2026-11-19T23:00:00.000Z');
    expect(zonedStartOfDay('Europe/Rome', '2026-07-01')).toBe('2026-06-30T22:00:00.000Z');
    expect(zonedStartOfDay('Asia/Kolkata', '2026-11-20')).toBe('2026-11-19T18:30:00.000Z');
  });

  it('counts room nights from check-in to check-out, same-day stays and open stays', () => {
    const nights = occupiedNights(
      [
        { room_id: 'a', checked_in_at: '2026-11-10T14:00:00Z', checked_out_at: '2026-11-13T09:00:00Z' },
        { room_id: 'b', checked_in_at: '2026-11-12T10:00:00Z', checked_out_at: '2026-11-12T16:00:00Z' },
        { room_id: 'a', checked_in_at: '2026-11-13T15:00:00Z', checked_out_at: null },
      ],
      'UTC', '2026-11-11', '2026-11-15', '2026-11-14',
    );
    expect(Object.fromEntries(nights)).toEqual({ '2026-11-11': 1, '2026-11-12': 2, '2026-11-13': 1, '2026-11-14': 1 });
  });
});

describe('usage upload', () => {
  it('stores viewing and app launches once, however often the TV retries', async () => {
    const events = [
      channel('s1', 'ch-news', 'News 24', sessionStart, 90 * 60),
      channel('s2', 'ch-sport', 'Sport One', sessionStart + 2 * HOUR, 30 * 60),
      app_('a1', 'com.netflix.ninja', 'Netflix', sessionStart + 5 * 60_000),
    ];
    expect((await upload(tvs['101']!, events).expect(200)).body).toEqual({ accepted: 3, duplicates: 0, ignored: 0 });
    expect((await upload(tvs['101']!, events).expect(200)).body).toEqual({ accepted: 0, duplicates: 3, ignored: 0 });
    const rows = await db('usage_events').where('device_id', tvs['101']!.deviceId).orderBy('started_at');
    expect(rows.filter((r) => r.subject === 'ch-news').map((r) => Number(r.seconds))).toEqual([1200, 3600, 600]);
    expect(rows.every((r) => r.room_id === rooms['101']!.id && r.hotel_id === hotel.id)).toBe(true);
  });

  it('drops events that are too old or end in the future', async () => {
    const res = await upload(tvs['102']!, [
      channel('old', 'ch-news', 'News 24', Date.now() - 40 * 24 * HOUR, 600),
      channel('future', 'ch-news', 'News 24', Date.now() + HOUR, 600),
      channel('live', 'ch-news', 'News 24', Date.now() - 10 * 60_000, 1200),
      channel('s3', 'ch-news', 'News 24', sessionStart, 15 * 60),
    ]).expect(200);
    expect(res.body).toEqual({ accepted: 1, duplicates: 0, ignored: 3 });
  });

  it('rejects malformed batches and unknown TVs', async () => {
    await upload(tvs['102']!, [{ ...channel('bad id!', 'x', 'x', sessionStart, 60) }]).expect(422);
    await upload(tvs['102']!, [{ ...channel('neg', 'x', 'x', sessionStart, -1) }]).expect(422);
    await api().post('/api/v1/device/usage').send({ events: [] }).expect(401);
  });
});

describe('analytics report', () => {
  it('sums viewing, launches, occupancy and the busiest channels for the period', async () => {
    const r = await report({ hotelId: hotel.id, from: addDays(today, -6), to: today });
    expect(r.days).toBe(7);
    expect(r.rooms).toBe(4);
    expect(r.tvs).toBe(2);
    expect(r.totals).toMatchObject({ viewingSeconds: 90 * 60 + 30 * 60 + 15 * 60, channelSessions: 3, appLaunches: 1, activeTvs: 2, roomNights: 1, occupancyPercent: 3.6 });
    expect(r.channels.map((c) => [c.label, c.viewingSeconds, c.sessions, c.tvs])).toEqual([
      ['News 24', 105 * 60, 2, 2],
      ['Sport One', 30 * 60, 1, 1],
    ]);
    expect(r.channels[0]!.sharePercent).toBe(77.8);
    expect(r.apps).toEqual([{ subject: 'com.netflix.ninja', label: 'Netflix', launches: 1, tvs: 1 }]);

    const day = r.daily.find((d) => d.date === sessionDate)!;
    expect(day).toMatchObject({ activeTvs: 2, appLaunches: 1 });
    expect(r.daily.find((d) => d.date === today)).toMatchObject({ occupiedRooms: 1, occupancyPercent: 25 });
    expect(r.daily).toHaveLength(7);
    expect(r.hourly).toHaveLength(24);
    expect(r.hourly[sessionHour]!.viewingSeconds).toBe(20 * 60 + 15 * 60);
    expect(r.previous).toMatchObject({ from: addDays(today, -13), to: addDays(today, -7), viewingSeconds: 0, roomNights: 0 });
  });

  it('keeps hotels apart and checks the period', async () => {
    const quiet = await report({ hotelId: hotelB.id, from: addDays(today, -6), to: today });
    expect(quiet.totals.viewingSeconds).toBe(0);
    expect(quiet.totals.occupancyPercent).toBeNull();
    const all = await report({ from: addDays(today, -6), to: today });
    expect(all.totals.viewingSeconds).toBeGreaterThanOrEqual(135 * 60);
    await api().get('/api/v1/analytics').query({ from: today, to: addDays(today, -1) }).set(auth(token)).expect(422);
    await api().get('/api/v1/analytics').query({ from: addDays(today, -400), to: today }).set(auth(token)).expect(422);
    await api().get('/api/v1/analytics').query({ from: '2026-13-01', to: today }).set(auth(token)).expect(422);
    await api().get('/api/v1/analytics').query({ hotelId: '00000000-0000-4000-8000-000000000000', from: today, to: today }).set(auth(token)).expect(404);
  });

  it('exports report tables as CSV and records the export', async () => {
    const res = await api().get('/api/v1/analytics/export').query({ hotelId: hotel.id, from: addDays(today, -6), to: today, report: 'channels' }).set(auth(token)).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const lines = res.text.trim().split('\n');
    expect(lines[0]).toBe('"channel_id","channel","viewing_hours","sessions","tvs","share_percent"');
    expect(lines[1]).toBe('"ch-news","News 24","1.75","2","2","77.8"');
    const daily = await api().get('/api/v1/analytics/export').query({ hotelId: hotel.id, from: addDays(today, -6), to: today, report: 'daily' }).set(auth(token)).expect(200);
    expect(daily.text.trim().split('\n')).toHaveLength(8);
    const audit = await db('audit_logs').where('action', 'analytics.export').count<{ n: number }[]>({ n: '*' }).first();
    expect(Number(audit?.n)).toBe(2);
  });

  it('purges usage past its retention', async () => {
    await db('usage_events').where('event_id', 's2').update({ started_at: new Date(Date.now() - 500 * 24 * HOUR).toISOString() });
    expect(await analyticsService.purge()).toBe(1);
  });
});
