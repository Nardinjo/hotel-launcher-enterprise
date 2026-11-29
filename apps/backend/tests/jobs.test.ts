import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Alert, DeviceConfig, DeviceRegistrationResponse, GuestMessage, Hotel } from '@hle/shared';
import { db } from '../src/database/knex.js';
import { runFleetSnapshot, runFleetSweep, SNAPSHOT_INTERVAL_MS } from '../src/jobs/fleet.job.js';
import { deviceService } from '../src/services/device.service.js';
import { monitoringService } from '../src/services/monitoring.service.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
let quiet: DeviceRegistrationResponse;
let talking: DeviceRegistrationResponse;

const api = () => request(app);
const device = (tv: DeviceRegistrationResponse) => ({ Authorization: `Device ${tv.deviceId}:${tv.deviceSecret}` });

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotel = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'JOBS', name: 'Jobs Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  const code = (await api().post(`/api/v1/hotels/${hotel.id}/enrollment-codes`).set(auth(token)).send({ maxUses: 5 }).expect(201)).body.code as string;
  quiet = (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId: 'jobs-quiet-0001' }).expect(201)).body;
  talking = (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId: 'jobs-talking-0001' }).expect(201)).body;
  for (const tv of [quiet, talking]) await deviceService.heartbeat(tv.deviceId, { metrics: {} }, null);
  await deviceService.flushPublished();
});

afterAll(() => vi.restoreAllMocks());

describe('the fleet sweep (every 30 seconds)', () => {
  it('marks TVs that went silent offline, raises their alerts and sends scheduled messages that are due', async () => {
    // One TV last heard from 20 minutes ago; a message scheduled for later, now due.
    await db('devices').where({ id: quiet.deviceId }).update({ last_seen_at: new Date(Date.now() - 20 * 60_000).toISOString() });
    const sendAt = new Date(Date.now() + 3_600_000).toISOString();
    const message = (await api().post('/api/v1/messages').set(auth(token)).send({ hotelId: hotel.id, kind: 'message', title: 'Breakfast moved', body: 'Breakfast is on the terrace today.', translations: {}, audience: 'all', roomIds: [], floors: [], sendAt, expiresInMinutes: 120 }).expect(201)).body as GuestMessage;
    expect(message.status).toBe('scheduled');
    expect(((await api().get('/api/v1/device/config').set(device(talking)).expect(200)).body as DeviceConfig).messages).toEqual([]);
    await db('guest_messages').where({ id: message.id }).update({ send_at: new Date(Date.now() - 1000).toISOString() });

    const result = await runFleetSweep();
    expect(result).toMatchObject({ markedOffline: 1, messagesSent: 1 });
    expect((await db('devices').where({ id: quiet.deviceId }).first()).status).toBe('offline');
    expect((await db('devices').where({ id: talking.deviceId }).first()).status).toBe('online');
    expect(((await api().get('/api/v1/device/config').set(device(talking)).expect(200)).body as DeviceConfig).messages.map((m) => m.title)).toEqual(['Breakfast moved']);

    // Running again changes nothing: the work is done once.
    expect(await runFleetSweep()).toMatchObject({ markedOffline: 0, messagesSent: 0 });
  });

  it('raises an offline alert once the TV has been silent past the rule', async () => {
    await monitoringService.evaluate(Date.now() + 60 * 60_000);
    const alerts = (await api().get('/api/v1/alerts').query({ status: 'active', deviceId: quiet.deviceId }).set(auth(token)).expect(200)).body.data as Alert[];
    expect(alerts.map((a) => a.type)).toEqual(['device_offline']);
  });

  it('keeps going when one part fails, and logs it', async () => {
    const spy = vi.spyOn(monitoringService, 'evaluate').mockRejectedValueOnce(new Error('database went away'));
    await db('devices').where({ id: talking.deviceId }).update({ last_seen_at: new Date(Date.now() - 20 * 60_000).toISOString() });
    const result = await runFleetSweep();
    expect(spy).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ markedOffline: 1, offlineAlerts: 0 });
  });
});

describe('fleet snapshots (every 5 minutes)', () => {
  it('records each hotel’s TV counts at the slot time and drops snapshots past 90 days', async () => {
    const old = new Date(Date.now() - 91 * 86_400_000).toISOString();
    await db('fleet_snapshots').insert({ taken_at: old, hotel_id: hotel.id, online: 9, offline: 0, warning: 0 });
    await runFleetSnapshot();
    const rows = await db('fleet_snapshots').where({ hotel_id: hotel.id }).orderBy('taken_at');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ online: 0, offline: 2, warning: 0 });
    expect(Date.parse(rows[0].taken_at) % SNAPSHOT_INTERVAL_MS).toBe(0);
    // A second run in the same slot replaces, not adds.
    await runFleetSnapshot();
    expect(await db('fleet_snapshots').where({ hotel_id: hotel.id })).toHaveLength(1);
  });
});
