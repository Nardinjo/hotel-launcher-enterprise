import { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Alert, Device, DeviceRegistrationResponse } from '@hle/shared';
import { takeFleetSnapshot } from '../src/jobs/fleet.job.js';
import { normalizeEnrollmentCode } from '../src/services/enrollment.service.js';
import { createSocketServer } from '../src/socket/index.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotelA: { id: string };
let hotelB: { id: string };
let room101: { id: string };
const httpServer = createServer();
let url = '';
let closeSockets: () => Promise<void>;
const sockets: Socket[] = [];

const waitFor = <T>(socket: Socket, event: string, predicate: (p: T) => boolean = () => true, timeoutMs = 4000) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs);
    const handler = (p: T) => {
      if (!predicate(p)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(p);
    };
    socket.on(event, handler);
  });

async function enrollmentCode(hotelId: string, body: Record<string, unknown> = {}) {
  const res = await request(app).post(`/api/v1/hotels/${hotelId}/enrollment-codes`).set(auth(token)).send(body);
  expect(res.status).toBe(201);
  return res.body as { id: string; code: string };
}

async function registerTv(code: string, hardwareId: string, extra: Record<string, unknown> = {}) {
  return request(app)
    .post('/api/v1/devices/register')
    .send({ enrollmentCode: code, hardwareId, manufacturer: 'Philips', model: '55PUS8', androidVersion: '11', sdkInt: 30, launcherVersion: '0.1.0', macAddress: 'AA:BB:CC:DD:EE:01', ...extra });
}

/** Connects a simulated TV and resolves once the server has confirmed its registration. */
function connectDevice(reg: DeviceRegistrationResponse): Promise<{ socket: Socket; registered: { hotelId: string; heartbeatIntervalSeconds: number } }> {
  const s = ioClient(`${url}/device`, { transports: ['websocket'], auth: { deviceId: reg.deviceId, secret: reg.deviceSecret }, reconnection: false });
  sockets.push(s);
  return new Promise((resolve, reject) => {
    s.on('registered', (registered) => resolve({ socket: s, registered }));
    s.on('connect_error', reject);
  });
}

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  httpServer.on('request', app);
  closeSockets = createSocketServer(httpServer).close;
  await new Promise<void>((r) => httpServer.listen(0, r));
  url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
});

afterAll(async () => {
  sockets.forEach((s) => s.close());
  await closeSockets();
});

describe('hotels and rooms', () => {
  it('creates, validates, lists and updates hotels', async () => {
    const a = await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'TIP-01', name: 'Tripoli Grand', timezone: 'Africa/Tripoli', city: 'Tripoli', country: 'LY' });
    expect(a.status).toBe(201);
    hotelA = a.body;
    const b = await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'ROM-02', name: 'Roma Palace', timezone: 'Europe/Rome' });
    hotelB = b.body;
    expect((await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'tip-01', name: 'Dup', timezone: 'UTC' })).status).toBe(409);
    const badTz = await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'X1', name: 'X', timezone: 'Mars/Olympus' });
    expect(badTz.status).toBe(422);
    const list = await request(app).get('/api/v1/hotels').query({ search: 'roma' }).set(auth(token));
    expect(list.body.data.map((h: { code: string }) => h.code)).toEqual(['ROM-02']);
    const upd = await request(app).patch(`/api/v1/hotels/${hotelB.id}`).set(auth(token)).send({ phone: '+39 06 000' });
    expect(upd.body.phone).toBe('+39 06 000');
  });

  it('manages rooms with per-hotel unique numbers', async () => {
    const r = await request(app).post(`/api/v1/hotels/${hotelA.id}/rooms`).set(auth(token)).send({ number: '101', floor: '1', roomType: 'Deluxe' });
    expect(r.status).toBe(201);
    room101 = r.body;
    await request(app).post(`/api/v1/hotels/${hotelA.id}/rooms`).set(auth(token)).send({ number: '102', floor: '1', occupied: true });
    expect((await request(app).post(`/api/v1/hotels/${hotelA.id}/rooms`).set(auth(token)).send({ number: '101' })).status).toBe(409);
    expect((await request(app).post(`/api/v1/hotels/${hotelB.id}/rooms`).set(auth(token)).send({ number: '101' })).status).toBe(201);
    const occupied = await request(app).get(`/api/v1/hotels/${hotelA.id}/rooms`).query({ occupied: 'true' }).set(auth(token));
    expect(occupied.body.data.map((x: { number: string }) => x.number)).toEqual(['102']);
    const upd = await request(app).patch(`/api/v1/hotels/${hotelA.id}/rooms/${room101.id}`).set(auth(token)).send({ status: 'maintenance' });
    expect(upd.body.status).toBe('maintenance');
    await request(app).patch(`/api/v1/hotels/${hotelA.id}/rooms/${room101.id}`).set(auth(token)).send({ status: 'available' });
    // A room id from another hotel is not reachable through this hotel.
    expect((await request(app).get(`/api/v1/hotels/${hotelB.id}/rooms/${room101.id}`).set(auth(token))).status).toBe(404);
  });

  it('confines hotel-scoped users to their hotels', async () => {
    const roles = (await request(app).get('/api/v1/roles').set(auth(token))).body.data as { id: string; key: string }[];
    const tech = roles.find((r) => r.key === 'technician')!;
    const created = await request(app)
      .post('/api/v1/users')
      .set(auth(token))
      .send({ email: 'tech-a@hotel.test', fullName: 'Tech A', password: 'Strong-Password-9', roleIds: [tech.id], mustChangePassword: false, allHotels: false, hotelIds: [hotelA.id] });
    expect(created.status).toBe(201);
    expect(created.body.allHotels).toBe(false);
    expect(created.body.hotelIds).toEqual([hotelA.id]);
    const t = (await login(app, 'tech-a@hotel.test', 'Strong-Password-9')).accessToken;
    const list = await request(app).get('/api/v1/hotels').set(auth(t));
    expect(list.body.data.map((h: { id: string }) => h.id)).toEqual([hotelA.id]);
    expect((await request(app).get(`/api/v1/hotels/${hotelB.id}`).set(auth(t))).status).toBe(404);
    expect((await request(app).get(`/api/v1/hotels/${hotelB.id}/rooms`).set(auth(t))).status).toBe(404);
  });
});

describe('TV enrolment', () => {
  it('registers a TV with a human-typable code and rejects bad codes', async () => {
    const { code } = await enrollmentCode(hotelA.id, { label: 'Floor 1', maxUses: 2 });
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
    const typed = code.toLowerCase().replace('-', ' ');
    const res = await registerTv(typed, 'hw-0001-aaaa');
    expect(res.status).toBe(201);
    expect(res.body.hotelId).toBe(hotelA.id);
    expect(res.body.deviceSecret.length).toBeGreaterThan(30);
    expect((await registerTv('ZZZZZ-ZZZZZ', 'hw-0002-bbbb')).status).toBe(401);
    await registerTv(code, 'hw-0003-cccc');
    const exhausted = await registerTv(code, 'hw-0004-dddd');
    expect(exhausted.status).toBe(401);
    expect(exhausted.body.error.code).toBe('INVALID_ENROLLMENT_CODE');
  });

  it('normalises look-alike characters', () => {
    expect(normalizeEnrollmentCode('ab0o1-il ')).toBe('AB00111');
  });

  it('rejects revoked codes and re-enrolment rotates the secret', async () => {
    const t = await enrollmentCode(hotelA.id);
    await request(app).delete(`/api/v1/hotels/${hotelA.id}/enrollment-codes/${t.id}`).set(auth(token)).expect(204);
    expect((await registerTv(t.code, 'hw-0005-eeee')).status).toBe(401);

    const fresh = await enrollmentCode(hotelA.id);
    const first = (await registerTv(fresh.code, 'hw-0006-ffff')).body as DeviceRegistrationResponse;
    const second = (await registerTv(fresh.code, 'hw-0006-ffff')).body as DeviceRegistrationResponse;
    expect(second.deviceId).toBe(first.deviceId);
    const stale = ioClient(`${url}/device`, { transports: ['websocket'], auth: { deviceId: first.deviceId, secret: first.deviceSecret }, reconnection: false });
    sockets.push(stale);
    const err = await new Promise<Error & { data?: { code: string } }>((resolve) => stale.on('connect_error', resolve));
    expect(err.data?.code).toBe('DEVICE_UNAUTHORIZED');

    // Malformed ids are rejected as unauthorised, not as a server error (Postgres uuid columns).
    const bogus = ioClient(`${url}/device`, { transports: ['websocket'], auth: { deviceId: 'not-a-uuid', secret: 'x' }, reconnection: false });
    sockets.push(bogus);
    const bogusErr = await new Promise<Error & { data?: { code: string } }>((resolve) => bogus.on('connect_error', resolve));
    expect(bogusErr.data?.code).toBe('DEVICE_UNAUTHORIZED');

    const found = (await request(app).get('/api/v1/devices').query({ search: 'hw-0006' }).set(auth(token))).body as { data: { id: string }[] };
    expect(found.data.map((d) => d.id)).toEqual([second.deviceId]);
  });
});

describe('live fleet', () => {
  let reg: DeviceRegistrationResponse;
  let admin: Socket;

  beforeAll(async () => {
    const { code } = await enrollmentCode(hotelA.id);
    reg = (await registerTv(code, 'hw-live-0001', { manufacturer: 'Samsung' })).body;
    admin = ioClient(`${url}/admin`, { transports: ['websocket'], auth: { token } });
    sockets.push(admin);
    await new Promise<void>((r) => admin.on('connect', () => r()));
    expect((await admin.emitWithAck('subscribe:fleet')).ok).toBe(true);
  });

  it('goes online on heartbeat and streams updates to admins', async () => {
    const online = waitFor<{ deviceId: string }>(admin, 'deviceOnline', (p) => p.deviceId === reg.deviceId);
    const { socket: tv, registered } = await connectDevice(reg);
    expect(registered.hotelId).toBe(hotelA.id);
    const ack = await tv.emitWithAck('heartbeat', { metrics: { cpuPercent: 12, temperatureC: 48, memoryUsedMb: 900, memoryTotalMb: 2048, storageUsedMb: 3000, storageTotalMb: 8000, uptimeSeconds: 3600 } });
    expect(ack).toEqual({ ok: true, status: 'online' });
    await online;
    const d = (await request(app).get(`/api/v1/devices/${reg.deviceId}`).set(auth(token))).body as Device;
    expect(d.status).toBe('online');
    expect(d.metrics?.temperatureC).toBe(48);
    expect(d.lastSeenAt).toBeTruthy();
  });

  it('raises and clears health alerts from heartbeat metrics', async () => {
    const tv = sockets.find((s) => (s.auth as { deviceId?: string }).deviceId === reg.deviceId)!;
    const raised = waitFor<Alert>(admin, 'alerts', (a) => a.type === 'device_high_temperature' && a.status === 'open');
    expect((await tv.emitWithAck('heartbeat', { metrics: { temperatureC: 82 } })).status).toBe('warning');
    const alert = await raised;
    expect(alert.deviceId).toBe(reg.deviceId);
    // Repeated hot heartbeats don't duplicate the alert.
    await tv.emitWithAck('heartbeat', { metrics: { temperatureC: 83 } });
    const active = await request(app).get('/api/v1/alerts').query({ status: 'active', deviceId: reg.deviceId }).set(auth(token));
    expect(active.body.meta.total).toBe(1);
    const resolved = waitFor<Alert>(admin, 'alerts', (a) => a.id === alert.id && a.status === 'resolved');
    expect((await tv.emitWithAck('heartbeat', { metrics: { temperatureC: 50 } })).status).toBe('online');
    await resolved;
  });

  it('rejects malformed heartbeats', async () => {
    const tv = sockets.find((s) => (s.auth as { deviceId?: string }).deviceId === reg.deviceId)!;
    expect((await tv.emitWithAck('heartbeat', { metrics: { cpuPercent: 500 } })).ok).toBe(false);
  });

  it('assigns the TV to a room of its own hotel only', async () => {
    const foreignRoom = (await request(app).get(`/api/v1/hotels/${hotelB.id}/rooms`).set(auth(token))).body.data[0];
    expect((await request(app).patch(`/api/v1/devices/${reg.deviceId}`).set(auth(token)).send({ roomId: foreignRoom.id })).status).toBe(422);
    const ok = await request(app).patch(`/api/v1/devices/${reg.deviceId}`).set(auth(token)).send({ roomId: room101.id, name: 'Room 101 TV' });
    expect(ok.body.roomNumber).toBe('101');
    expect(ok.body.name).toBe('Room 101 TV');
  });

  it('summarises the fleet for the dashboard', async () => {
    const summary = (await request(app).get('/api/v1/dashboard/summary').set(auth(token))).body;
    expect(summary.hotels).toEqual({ total: 2, active: 2 });
    expect(summary.rooms.total).toBe(3);
    expect(summary.rooms.occupied).toBe(1);
    expect(summary.devices.online).toBe(1);
    expect(summary.devices.total).toBeGreaterThanOrEqual(4);
    await takeFleetSnapshot();
    const trends = (await request(app).get('/api/v1/dashboard/trends').query({ hours: 1 }).set(auth(token))).body.data;
    expect(trends.at(-1).online).toBe(1);
    const breakdowns = (await request(app).get('/api/v1/dashboard/breakdowns').set(auth(token))).body;
    expect(breakdowns.brands.map((b: { label: string }) => b.label)).toEqual(expect.arrayContaining(['Philips', 'Samsung']));
    const system = (await request(app).get('/api/v1/dashboard/system').set(auth(token))).body;
    expect(system.database.status).toBe('up');
    expect(system.realtime.deviceClients).toBeGreaterThanOrEqual(1);
  });

  it('scopes dashboard numbers to the user’s hotels', async () => {
    const t = (await login(app, 'tech-a@hotel.test', 'Strong-Password-9')).accessToken;
    const summary = (await request(app).get('/api/v1/dashboard/summary').set(auth(t))).body;
    expect(summary.hotels.total).toBe(1);
    expect(summary.rooms.total).toBe(2);
  });

  it('marks the TV offline when it disconnects', async () => {
    const tv = sockets.find((s) => (s.auth as { deviceId?: string }).deviceId === reg.deviceId)!;
    const offline = waitFor<{ deviceId: string }>(admin, 'deviceOffline', (p) => p.deviceId === reg.deviceId);
    tv.close();
    await offline;
    expect((await request(app).get(`/api/v1/devices/${reg.deviceId}`).set(auth(token))).body.status).toBe('offline');
  });

  it('protects hotels that still have TVs and lists devices with filters', async () => {
    expect((await request(app).delete(`/api/v1/hotels/${hotelA.id}`).set(auth(token))).status).toBe(409);
    const list = await request(app).get('/api/v1/devices').query({ hotelId: hotelA.id, search: '101', sort: 'room' }).set(auth(token));
    expect(list.body.data.map((d: Device) => d.id)).toEqual([reg.deviceId]);
    expect(JSON.stringify(list.body)).not.toMatch(/secret/i);
  });
});
