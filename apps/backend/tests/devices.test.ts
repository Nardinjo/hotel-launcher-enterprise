import { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Device, DeviceConfig, DeviceFacets, DeviceHistory, DeviceRegistrationResponse, Hotel, Paginated, Room } from '@hle/shared';
import { computeAvailability, nextIpAddress, toMetricSample } from '../src/services/device.service.js';
import { createSocketServer } from '../src/socket/index.js';
import { parseCsv } from '../src/utils/csv.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
let otherHotel: Hotel;
const httpServer = createServer();
let url = '';
let closeSockets: () => Promise<void>;
const sockets: Socket[] = [];
const tvs: DeviceRegistrationResponse[] = [];
let foreignTv: DeviceRegistrationResponse;

async function register(hotelId: string, hardwareId: string, extra: Record<string, unknown> = {}) {
  const code = (await request(app).post(`/api/v1/hotels/${hotelId}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  const res = await request(app)
    .post('/api/v1/devices/register')
    .send({ enrollmentCode: code, hardwareId, manufacturer: 'Samsung', model: 'HG55BU800', androidVersion: '12', sdkInt: 31, launcherVersion: '0.4.0', ...extra });
  expect(res.status).toBe(201);
  return res.body as DeviceRegistrationResponse;
}

function connect(reg: DeviceRegistrationResponse): Promise<Socket> {
  const s = ioClient(`${url}/device`, { transports: ['websocket'], auth: { deviceId: reg.deviceId, secret: reg.deviceSecret }, reconnection: false });
  sockets.push(s);
  return new Promise((resolve, reject) => {
    s.on('registered', () => resolve(s));
    s.on('connect_error', reject);
  });
}

const get = <T>(path: string, query: Record<string, string | number> = {}) => request(app).get(`/api/v1${path}`).query(query).set(auth(token)).expect(200).then((r) => r.body as T);

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  httpServer.on('request', app);
  closeSockets = createSocketServer(httpServer).close;
  await new Promise<void>((r) => httpServer.listen(0, r));
  url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  hotel = (await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'FLEET-01', name: 'Fleet Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  otherHotel = (await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'FLEET-02', name: 'Other Fleet Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  tvs.push(await register(hotel.id, 'fleet-tv-0001'));
  tvs.push(await register(hotel.id, 'fleet-tv-0002'));
  tvs.push(await register(hotel.id, 'fleet-tv-0003', { manufacturer: 'Philips', model: '50HFL5114U', launcherVersion: '0.5.0' }));
  foreignTv = await register(otherHotel.id, 'fleet-tv-9999');
});

afterAll(async () => {
  sockets.forEach((s) => s.close());
  await closeSockets();
});

describe('availability', () => {
  const H = 3_600_000;
  it('measures connected time and leaves out time before anything is known', () => {
    expect(computeAvailability(0, 10 * H, null, [])).toBeNull();
    expect(computeAvailability(0, 10 * H, 'online', [])).toBe(100);
    expect(computeAvailability(0, 10 * H, 'offline', [{ type: 'online', at: 5 * H }])).toBe(50);
    // Unknown for the first 2h, then registered (offline) 2h, online 6h.
    expect(computeAvailability(0, 10 * H, null, [{ type: 'registered', at: 2 * H }, { type: 'online', at: 4 * H }])).toBe(75);
    expect(computeAvailability(0, 10 * H, 'online', [{ type: 'offline', at: 1 * H }, { type: 'online', at: 2 * H }, { type: 'replaced', at: 3 * H }])).toBe(90);
  });

  it('downsamples heartbeats to five-minute slots with percentages', () => {
    const s = toMetricSample('d', { memoryUsedMb: 512, memoryTotalMb: 2048, storageUsedMb: 3, storageTotalMb: 0, cpuPercent: 7 }, Date.parse('2026-11-28T10:07:31Z'));
    expect(s).toMatchObject({ taken_at: '2026-11-28T10:05:00.000Z', memory_used_percent: 25, storage_used_percent: null, cpu_percent: 7, temperature_c: null });
  });
});

describe('health history', () => {
  it('records heartbeats, connection events and availability', async () => {
    const tv = await connect(tvs[0]!);
    await tv.emitWithAck('heartbeat', { metrics: { cpuPercent: 31, memoryUsedMb: 1024, memoryTotalMb: 2048, temperatureC: 52, wifiRssi: -61 } });
    await tv.emitWithAck('heartbeat', { metrics: { cpuPercent: 99 } }); // same slot: ignored
    const history = await get<DeviceHistory>(`/devices/${tvs[0]!.deviceId}/history`, { hours: 6 });
    expect(history.samples).toHaveLength(1);
    expect(history.samples[0]).toMatchObject({ cpuPercent: 31, memoryUsedPercent: 50, temperatureC: 52, wifiRssi: -61 });
    expect(history.events.map((e) => e.type)).toEqual(['online', 'registered']);
    expect(history.availabilityPercent).toBeGreaterThan(0);

    tv.close();
    await new Promise((r) => setTimeout(r, 200));
    const after = await get<DeviceHistory>(`/devices/${tvs[0]!.deviceId}/history`);
    expect(after.events[0]!.type).toBe('offline');

    await request(app).get(`/api/v1/devices/${tvs[0]!.deviceId}/history`).query({ hours: 0 }).set(auth(token)).expect(422);
    await request(app).get(`/api/v1/devices/${tvs[0]!.deviceId}/history`).query({ hours: 24 * 15 }).set(auth(token)).expect(422);
  });
});

describe('TVs whose router gives them a new address (DHCP)', () => {
  it('stay the same TV, signed in by id and secret; the stored address follows the one they report', async () => {
    const reg = tvs[2]!;
    const tv = await connect(reg);
    await tv.emitWithAck('heartbeat', { ipAddress: '192.168.1.40', metrics: {} });
    expect((await get<Device>(`/devices/${reg.deviceId}`)).ipAddress).toBe('192.168.1.40');
    tv.close();

    // Next morning the router hands the TV another address: it connects again with the same credentials.
    const again = await connect(reg);
    const ack = await again.emitWithAck('heartbeat', { ipAddress: '192.168.1.77', metrics: {} });
    expect(ack).toMatchObject({ ok: true });
    const device = await get<Device>(`/devices/${reg.deviceId}`);
    expect(device.ipAddress).toBe('192.168.1.77');
    expect(device.status).not.toBe('offline');

    const history = await get<DeviceHistory>(`/devices/${reg.deviceId}/history`);
    const moves = history.events.filter((e) => e.type === 'address_changed').map((e) => e.details);
    expect(moves[0]).toEqual({ from: '192.168.1.40', to: '192.168.1.77' });

    // A heartbeat without an address keeps the one the TV reported.
    await again.emitWithAck('heartbeat', { metrics: {} });
    expect((await get<Device>(`/devices/${reg.deviceId}`)).ipAddress).toBe('192.168.1.77');
    again.close();
  });

  it('picks the address to store', () => {
    expect(nextIpAddress('192.168.1.40', '192.168.1.77', '203.0.113.9')).toBe('192.168.1.77');
    expect(nextIpAddress('192.168.1.77', '192.168.1.77', '203.0.113.9')).toBeUndefined();
    expect(nextIpAddress('192.168.1.77', undefined, '203.0.113.9')).toBeUndefined();
    expect(nextIpAddress('', undefined, '203.0.113.9')).toBe('203.0.113.9');
    expect(nextIpAddress('', '  ', null)).toBeUndefined();
  });
});

describe('tags, filters and export', () => {
  it('sets tags on one TV and validates them', async () => {
    const id = tvs[0]!.deviceId;
    const res = await request(app).put(`/api/v1/devices/${id}/tags`).set(auth(token)).send({ tags: ['Lobby', 'suites', 'lobby'] });
    expect(res.status).toBe(200);
    expect((res.body as Device).tags).toEqual(['lobby', 'suites']);
    for (const tags of [['has space'], ['-dash'], ['x'.repeat(41)], Array.from({ length: 21 }, (_, i) => `t${i}`)]) {
      expect((await request(app).put(`/api/v1/devices/${id}/tags`).set(auth(token)).send({ tags })).status).toBe(422);
    }
  });

  it('adds and removes tags on many TVs, only within reach', async () => {
    const ids = tvs.map((t) => t.deviceId);
    expect((await request(app).post('/api/v1/devices/bulk-tags').set(auth(token)).send({ deviceIds: ids, add: ['floor-2'] }).expect(200)).body).toEqual({ updated: 3 });
    await request(app).post('/api/v1/devices/bulk-tags').set(auth(token)).send({ deviceIds: [ids[0]], remove: ['suites'] }).expect(200);
    expect((await request(app).post('/api/v1/devices/bulk-tags').set(auth(token)).send({ deviceIds: ids })).status).toBe(422);
    const missing = await request(app).post('/api/v1/devices/bulk-tags').set(auth(token)).send({ deviceIds: [ids[0], '00000000-0000-4000-8000-000000000000'], add: ['x1'] });
    expect(missing.status).toBe(422);

    const roles = (await request(app).get('/api/v1/roles').set(auth(token))).body.data as { id: string; key: string }[];
    await request(app)
      .post('/api/v1/users')
      .set(auth(token))
      .send({ email: 'fleet-tech@hotel.test', fullName: 'Fleet Tech', password: 'Strong-Password-9', roleIds: [roles.find((r) => r.key === 'technician')!.id], mustChangePassword: false, allHotels: false, hotelIds: [otherHotel.id] })
      .expect(201);
    const techToken = (await login(app, 'fleet-tech@hotel.test', 'Strong-Password-9')).accessToken;
    expect((await request(app).post('/api/v1/devices/bulk-tags').set(auth(techToken)).send({ deviceIds: [ids[0]], add: ['x1'] })).status).toBe(422);
    expect((await request(app).put(`/api/v1/devices/${ids[0]}/tags`).set(auth(techToken)).send({ tags: [] })).status).toBe(404);
    expect((await request(app).put(`/api/v1/devices/${foreignTv.deviceId}/tags`).set(auth(techToken)).send({ tags: ['bar'] })).status).toBe(200);
    const techFacets = (await request(app).get('/api/v1/devices/facets').set(auth(techToken)).expect(200)).body as DeviceFacets;
    expect(techFacets.tags).toEqual([{ value: 'bar', count: 1 }]);
  });

  it('lists inventory facets and filters by them', async () => {
    const facets = await get<DeviceFacets>('/devices/facets', { hotelId: hotel.id });
    expect(facets.manufacturers).toEqual([{ value: 'Samsung', count: 2 }, { value: 'Philips', count: 1 }]);
    expect(facets.launcherVersions).toEqual([{ value: '0.4.0', count: 2 }, { value: '0.5.0', count: 1 }]);
    expect(facets.tags).toEqual([{ value: 'floor-2', count: 3 }, { value: 'lobby', count: 1 }]);

    const byTag = await get<Paginated<Device>>('/devices', { hotelId: hotel.id, tag: 'lobby' });
    expect(byTag.data.map((d) => d.id)).toEqual([tvs[0]!.deviceId]);
    const byModel = await get<Paginated<Device>>('/devices', { hotelId: hotel.id, model: '50HFL5114U' });
    expect(byModel.data.map((d) => d.id)).toEqual([tvs[2]!.deviceId]);
    const byVersion = await get<Paginated<Device>>('/devices', { hotelId: hotel.id, launcherVersion: '0.4.0', manufacturer: 'Samsung' });
    expect(byVersion.meta.total).toBe(2);
  });

  it('exports the filtered fleet as CSV', async () => {
    const res = await request(app).get('/api/v1/devices/export').query({ hotelId: hotel.id, tag: 'floor-2' }).set(auth(token)).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const rows = parseCsv(res.text).map((r) => r.cells);
    expect(rows[0]).toContain('launcher_version');
    expect(rows.length).toBe(4);
    const tagsCol = rows[0]!.indexOf('tags');
    expect(rows.slice(1).map((r) => r[tagsCol]).sort()).toEqual(['floor-2', 'floor-2', 'floor-2 lobby']);
  });
});

describe('replacing a TV', () => {
  it('moves the name, room and tags to the new TV and retires the old one', async () => {
    const room = (await request(app).post(`/api/v1/hotels/${hotel.id}/rooms`).set(auth(token)).send({ number: '701' }).expect(201)).body as Room;
    const [oldTv, newTv] = [tvs[0]!, tvs[1]!];
    await request(app).patch(`/api/v1/devices/${oldTv.deviceId}`).set(auth(token)).send({ name: 'Room 701 TV', roomId: room.id }).expect(200);

    expect((await request(app).post(`/api/v1/devices/${oldTv.deviceId}/replace`).set(auth(token)).send({ replacementId: oldTv.deviceId })).status).toBe(422);
    expect((await request(app).post(`/api/v1/devices/${oldTv.deviceId}/replace`).set(auth(token)).send({ replacementId: foreignTv.deviceId })).status).toBe(422);

    const newSocket = await connect(newTv);
    const reload = new Promise((resolve) => newSocket.once('configChanged', resolve));
    const res = await request(app).post(`/api/v1/devices/${oldTv.deviceId}/replace`).set(auth(token)).send({ replacementId: newTv.deviceId });
    expect(res.status).toBe(200);
    const replaced = res.body as Device;
    expect(replaced).toMatchObject({ id: newTv.deviceId, name: 'Room 701 TV', roomId: room.id, roomNumber: '701' });
    expect(replaced.tags).toEqual(['floor-2', 'lobby']);
    await reload;

    await request(app).get(`/api/v1/devices/${oldTv.deviceId}`).set(auth(token)).expect(404);
    expect((await request(app).get('/api/v1/device/config').set('Authorization', `Device ${oldTv.deviceId}:${oldTv.deviceSecret}`)).status).toBe(401);
    const config = (await request(app).get('/api/v1/device/config').set('Authorization', `Device ${newTv.deviceId}:${newTv.deviceSecret}`)).body as DeviceConfig;
    expect(config.room?.number).toBe('701');

    const history = await get<DeviceHistory>(`/devices/${newTv.deviceId}/history`);
    expect(history.events.find((e) => e.type === 'replaced')?.details).toMatchObject({ replacedName: 'Room 701 TV', replacedHardwareId: 'fleet-tv-0001' });
    const audit = (await get<Paginated<{ action: string }>>('/audit-logs', { entityId: newTv.deviceId })).data.map((a) => a.action);
    expect(audit).toContain('device.replace');
  });
});
