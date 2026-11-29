import request from 'supertest';
import type { Express } from 'express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WELCOME_SETTINGS,
  nextAlarmDate,
  type AuditLogEntry,
  type DeviceConfig,
  type DeviceRegistrationResponse,
  type DeviceWakeUpAlarm,
  type Hotel,
  type Paginated,
  type WakeUpAlarm,
  type WelcomeScreenSettings,
} from '@hle/shared';
import { eventBus } from '../src/realtime/event-bus.js';
import { localNow, zonedInstant } from '../src/utils/local-clock.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
let roomId: string;
let tv: DeviceRegistrationResponse;
let tv2: DeviceRegistrationResponse;
const api = () => request(app);
const deviceAuth = (d: DeviceRegistrationResponse) => ({ Authorization: `Device ${d.deviceId}:${d.deviceSecret}` });
const tvConfig = async (d = tv) => (await api().get('/api/v1/device/config').set(deviceAuth(d)).expect(200)).body as DeviceConfig;
const listAlarms = async () => (await api().get(`/api/v1/hotels/${hotel.id}/wake-up-alarms`).set(auth(token)).expect(200)).body as WakeUpAlarm[];
const settings = (over: Partial<WelcomeScreenSettings> = {}): WelcomeScreenSettings => ({ ...structuredClone(DEFAULT_WELCOME_SETTINGS), enabled: true, ...over });
const changed: { hotelId?: string; deviceId?: string }[] = [];
const off = eventBus.on('device.config_changed', (e) => changed.push(e));

async function enroll(hardwareId: string) {
  const code = (await api().post(`/api/v1/hotels/${hotel.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  return (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId }).expect(201)).body as DeviceRegistrationResponse;
}

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotel = (
    await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'WAKE', name: 'Hotel Wake', timezone: 'Europe/Tirane', defaultLanguage: 'en' }).expect(201)
  ).body as Hotel;
  roomId = ((await api().post(`/api/v1/hotels/${hotel.id}/rooms`).set(auth(token)).send({ number: '310', floor: '3' }).expect(201)).body as { id: string }).id;
  tv = await enroll('wake-tv-1');
  tv2 = await enroll('wake-tv-2');
  for (const d of [tv, tv2]) await api().patch(`/api/v1/devices/${d.deviceId}`).set(auth(token)).send({ roomId }).expect(200);
  await api().post(`/api/v1/hotels/${hotel.id}/rooms/${roomId}/check-in`).set(auth(token)).send({ guestName: 'Ben Ito' }).expect(200);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(() => off());

describe('alarm dates', () => {
  it('rings today while the time is ahead, else tomorrow', () => {
    expect(nextAlarmDate('07:30', { date: '2026-11-29', time: '06:00' })).toBe('2026-11-29');
    expect(nextAlarmDate('07:30', { date: '2026-11-29', time: '07:30' })).toBe('2026-11-30');
    expect(nextAlarmDate('07:30', { date: '2026-12-31', time: '22:00' })).toBe('2027-01-01');
  });

  it("reads the hotel's wall clock", () => {
    const at = new Date('2026-11-29T05:30:00Z');
    expect(localNow('Europe/Tirane', at)).toEqual({ date: '2026-11-29', time: '06:30' });
    expect(new Date(zonedInstant('Europe/Tirane', '2026-11-29', '06:30')).toISOString()).toBe(at.toISOString());
  });
});

describe('wake-up alarms', () => {
  it('needs the guest screens and alarms switched on before TVs may set one', async () => {
    await api().put('/api/v1/device/alarm').set(deviceAuth(tv)).send({ time: '07:00' }).expect(409);
    await api().put(`/api/v1/hotels/${hotel.id}/welcome`).set(auth(token)).send(settings({ alarm: { ...DEFAULT_WELCOME_SETTINGS.alarm, enabled: false } })).expect(200);
    await api().put('/api/v1/device/alarm').set(deviceAuth(tv)).send({ time: '07:00' }).expect(409);
    expect((await tvConfig()).welcome?.alarm).toBeNull();
    await api().put(`/api/v1/hotels/${hotel.id}/welcome`).set(auth(token)).send(settings()).expect(200);
    expect((await tvConfig()).welcome?.alarm).toEqual({ soundUrl: null, volumePercent: 60, snoozeMinutes: 9, ringMinutes: 10 });
  });

  it('lets the guest set an alarm that every TV in the room gets and staff see', async () => {
    await api().put('/api/v1/device/alarm').set(deviceAuth(tv)).send({ time: '7:00' }).expect(422);
    changed.length = 0;
    const set = (await api().put('/api/v1/device/alarm').set(deviceAuth(tv)).send({ time: '06:45' }).expect(200)).body as DeviceWakeUpAlarm;
    expect(set).toMatchObject({ time: '06:45', repeatDaily: false, date: nextAlarmDate('06:45', localNow('Europe/Tirane')) });
    expect(changed).toEqual(expect.arrayContaining([{ deviceId: tv.deviceId }, { deviceId: tv2.deviceId }]));
    expect((await tvConfig(tv2)).wakeUpAlarm).toEqual(set);

    const alarms = await listAlarms();
    expect(alarms).toHaveLength(1);
    expect(alarms[0]).toMatchObject({ roomNumber: '310', guestName: 'Ben Ito', time: '06:45', setBy: 'guest', setByEmail: null });

    await api().delete('/api/v1/device/alarm').set(deviceAuth(tv2)).expect(204);
    expect((await tvConfig()).wakeUpAlarm).toBeNull();
    expect(await listAlarms()).toEqual([]);
  });

  it('lets staff set and clear a room alarm, recorded in the audit log', async () => {
    const alarm = (await api().put(`/api/v1/hotels/${hotel.id}/rooms/${roomId}/wake-up-alarm`).set(auth(token)).send({ time: '05:30', repeatDaily: true }).expect(200)).body as WakeUpAlarm;
    expect(alarm).toMatchObject({ time: '05:30', repeatDaily: true, setBy: 'staff', setByEmail: ADMIN.email });
    expect((await tvConfig()).wakeUpAlarm).toMatchObject({ id: alarm.id, time: '05:30', repeatDaily: true });
    await api().delete(`/api/v1/hotels/${hotel.id}/rooms/${roomId}/wake-up-alarm`).set(auth(token)).expect(204);
    await api().delete(`/api/v1/hotels/${hotel.id}/rooms/${roomId}/wake-up-alarm`).set(auth(token)).expect(404);
    const log = (await api().get('/api/v1/audit-logs?action=room.wake_up_set').set(auth(token)).expect(200)).body as Paginated<AuditLogEntry>;
    expect(log.data[0]).toMatchObject({ entityId: roomId });
  });

  it('moves a daily alarm to the next day once it rang and ends a one-time alarm', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T04:00:00Z')); // 05:00 in Tirana
    const daily = (await api().put('/api/v1/device/alarm').set(deviceAuth(tv)).send({ time: '06:00', repeatDaily: true }).expect(200)).body as DeviceWakeUpAlarm;
    expect(daily.date).toBe('2026-11-29');
    // Too early: a TV cannot report a ring an hour ahead.
    await api().post('/api/v1/device/alarm/rang').set(deviceAuth(tv)).send({ alarmId: daily.id }).expect(204);
    expect((await tvConfig()).wakeUpAlarm?.date).toBe('2026-11-29');

    vi.setSystemTime(new Date('2026-11-29T05:00:30Z'));
    await api().post('/api/v1/device/alarm/rang').set(deviceAuth(tv)).send({ alarmId: daily.id }).expect(204);
    // The second TV in the room reports the same ring: nothing more happens.
    await api().post('/api/v1/device/alarm/rang').set(deviceAuth(tv2)).send({ alarmId: daily.id }).expect(204);
    expect((await tvConfig()).wakeUpAlarm).toMatchObject({ id: daily.id, date: '2026-11-30' });
    expect((await listAlarms())[0]?.lastRangAt).toBe('2026-11-29T05:00:30.000Z');

    const once = (await api().put('/api/v1/device/alarm').set(deviceAuth(tv)).send({ time: '06:10' }).expect(200)).body as DeviceWakeUpAlarm;
    vi.setSystemTime(new Date('2026-11-29T05:10:05Z'));
    await api().post('/api/v1/device/alarm/rang').set(deviceAuth(tv)).send({ alarmId: once.id }).expect(204);
    expect((await tvConfig()).wakeUpAlarm).toBeNull();
  });

  it('drops a missed one-time alarm and moves a missed daily one forward', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T04:00:00Z'));
    await api().put('/api/v1/device/alarm').set(deviceAuth(tv)).send({ time: '06:00' }).expect(200);
    vi.setSystemTime(new Date('2026-11-29T09:00:00Z'));
    expect((await tvConfig()).wakeUpAlarm).toBeNull();

    vi.setSystemTime(new Date('2026-11-29T04:00:00Z'));
    await api().put('/api/v1/device/alarm').set(deviceAuth(tv)).send({ time: '06:00', repeatDaily: true }).expect(200);
    vi.setSystemTime(new Date('2026-12-02T09:00:00Z'));
    expect((await tvConfig()).wakeUpAlarm?.date).toBe('2026-12-03');
  });

  it('clears the alarm when the guest checks out', async () => {
    await api().put('/api/v1/device/alarm').set(deviceAuth(tv)).send({ time: '08:00' }).expect(200);
    await api().post(`/api/v1/hotels/${hotel.id}/rooms/${roomId}/check-out`).set(auth(token)).expect(200);
    expect((await tvConfig()).wakeUpAlarm).toBeNull();
    expect(await listAlarms()).toEqual([]);
  });
});
