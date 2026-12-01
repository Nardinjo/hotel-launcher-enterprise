import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DeviceConfig, DeviceRegistrationResponse, Hotel, Paginated, Room, RoomStay, WelcomeScreen } from '@hle/shared';
import { createSocketServer } from '../src/socket/index.js';
import { localDate } from '../src/utils/time.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
const rooms: Room[] = [];
const httpServer = createServer();
let url = '';
let closeSockets: () => Promise<void>;
const sockets: Socket[] = [];

const roomUrl = (room: Room, suffix = '') => `/api/v1/hotels/${hotel.id}/rooms/${room.id}${suffix}`;
const tomorrow = (tz: string) => localDate(tz, new Date(Date.now() + 36 * 3600 * 1000));

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  httpServer.on('request', app);
  closeSockets = createSocketServer(httpServer).close;
  await new Promise<void>((r) => httpServer.listen(0, r));
  url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  const res = await request(app)
    .post('/api/v1/hotels')
    .set(auth(token))
    .send({ code: 'STAY-01', name: 'Harbour View', timezone: 'Pacific/Auckland', defaultLanguage: 'en', guestLanguages: ['en', 'de'] });
  expect(res.status).toBe(201);
  hotel = res.body as Hotel;
  for (const number of ['201', '202', '203']) {
    rooms.push((await request(app).post(`/api/v1/hotels/${hotel.id}/rooms`).set(auth(token)).send({ number, floor: '2' }).expect(201)).body as Room);
  }
});

afterAll(async () => {
  sockets.forEach((s) => s.close());
  await closeSockets();
});

describe('guest check-in and check-out', () => {
  it('validates the check-in form', async () => {
    const room = rooms[0]!;
    const cases = [
      {},
      { guestName: '   ' },
      { guestName: 'Ana', language: 'English' },
      { guestName: 'Ana', departureDate: '03/12/2026' },
      { guestName: 'Ana', extra: true },
    ];
    for (const body of cases) expect((await request(app).post(roomUrl(room, '/check-in')).set(auth(token)).send(body)).status).toBe(422);

    const past = await request(app).post(roomUrl(room, '/check-in')).set(auth(token)).send({ guestName: 'Ana', departureDate: '2020-01-01' });
    expect(past.status).toBe(422);
    const unoffered = await request(app).post(roomUrl(room, '/check-in')).set(auth(token)).send({ guestName: 'Ana', language: 'fr' });
    expect(unoffered.status).toBe(422);
    expect(JSON.stringify(unoffered.body)).toContain('does not offer fr');
  });

  it('checks a guest in, refuses a second guest and keeps the room occupied until check-out', async () => {
    const room = rooms[0]!;
    const departure = tomorrow(hotel.timezone);
    const res = await request(app).post(roomUrl(room, '/check-in')).set(auth(token)).send({ guestName: 'Anna Müller', language: 'de', departureDate: departure, notes: 'Late arrival' });
    expect(res.status).toBe(200);
    const checkedIn = res.body as Room;
    expect(checkedIn.occupied).toBe(true);
    expect(checkedIn.currentStay).toMatchObject({ guestName: 'Anna Müller', language: 'de', departureDate: departure, arrivalDate: localDate(hotel.timezone), checkedOutAt: null });
    expect(checkedIn.currentStay!.checkedInBy).toBe(ADMIN.email);

    expect((await request(app).post(roomUrl(room, '/check-in')).set(auth(token)).send({ guestName: 'Someone Else' })).status).toBe(409);
    expect((await request(app).patch(roomUrl(room)).set(auth(token)).send({ occupied: false })).status).toBe(409);

    const listed = (await request(app).get(`/api/v1/hotels/${hotel.id}/rooms`).query({ occupied: 'true' }).set(auth(token)).expect(200)).body as Paginated<Room>;
    expect(listed.data.map((r) => r.number)).toEqual(['201']);
    expect(listed.data[0]!.currentStay!.guestName).toBe('Anna Müller');

    const out = await request(app).post(roomUrl(room, '/check-out')).set(auth(token)).send();
    expect(out.status).toBe(200);
    expect(out.body).toMatchObject({ occupied: false, currentStay: null });
    expect((await request(app).post(roomUrl(room, '/check-out')).set(auth(token)).send()).status).toBe(409);
  });

  it('keeps the stay history newest first and records it in the audit log', async () => {
    const room = rooms[0]!;
    await request(app).post(roomUrl(room, '/check-in')).set(auth(token)).send({ guestName: 'Ben Carter' }).expect(200);
    const history = (await request(app).get(roomUrl(room, '/stays')).query({ pageSize: 10 }).set(auth(token)).expect(200)).body as Paginated<RoomStay>;
    expect(history.meta.total).toBe(2);
    expect(history.data.map((s) => s.guestName)).toEqual(['Ben Carter', 'Anna Müller']);
    expect(history.data[1]!.checkedOutBy).toBe(ADMIN.email);
    expect(history.data[0]!.checkedOutAt).toBeNull();

    const audit = (await request(app).get('/api/v1/audit-logs').query({ entityId: room.id, pageSize: 50 }).set(auth(token)).expect(200)).body as Paginated<{ action: string }>;
    const actions = audit.data.map((a) => a.action);
    expect(actions.filter((a) => a === 'room.check_in')).toHaveLength(2);
    expect(actions).toContain('room.check_out');
  });

  it('refuses rooms that are out of order and rooms of another hotel', async () => {
    const room = rooms[2]!;
    await request(app).patch(roomUrl(room)).set(auth(token)).send({ status: 'out_of_order' }).expect(200);
    expect((await request(app).post(roomUrl(room, '/check-in')).set(auth(token)).send({ guestName: 'Cara' })).status).toBe(409);
    await request(app).patch(roomUrl(room)).set(auth(token)).send({ status: 'available' }).expect(200);

    const other = (await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'STAY-02', name: 'Other', timezone: 'UTC' }).expect(201)).body as Hotel;
    expect((await request(app).post(`/api/v1/hotels/${other.id}/rooms/${room.id}/check-in`).set(auth(token)).send({ guestName: 'Cara' })).status).toBe(404);
  });

  it('does not let a room import mark a room with a guest as vacant', async () => {
    const res = await request(app)
      .post(`/api/v1/hotels/${hotel.id}/rooms/import`)
      .set(auth(token))
      .attach('file', Buffer.from('number,occupied\n201,no\n', 'utf8'), { filename: 'rooms.csv', contentType: 'text/csv' });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toContain('has a guest checked in');
  });
});

describe('bulk room status', () => {
  it('changes the status of many rooms at once and only within the hotel', async () => {
    const ids = [rooms[1]!.id, rooms[2]!.id];
    const res = await request(app).post(`/api/v1/hotels/${hotel.id}/rooms/bulk-status`).set(auth(token)).send({ roomIds: ids, status: 'maintenance' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ updated: 2 });
    const again = await request(app).post(`/api/v1/hotels/${hotel.id}/rooms/bulk-status`).set(auth(token)).send({ roomIds: ids, status: 'maintenance' });
    expect(again.body).toEqual({ updated: 0 });

    const maintenance = (await request(app).get(`/api/v1/hotels/${hotel.id}/rooms`).query({ status: 'maintenance' }).set(auth(token))).body as Paginated<Room>;
    expect(maintenance.data.map((r) => r.number).sort()).toEqual(['202', '203']);

    const foreign = (await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'STAY-03', name: 'Foreign', timezone: 'UTC' }).expect(201)).body as Hotel;
    const foreignRoom = (await request(app).post(`/api/v1/hotels/${foreign.id}/rooms`).set(auth(token)).send({ number: '1' }).expect(201)).body as Room;
    expect((await request(app).post(`/api/v1/hotels/${hotel.id}/rooms/bulk-status`).set(auth(token)).send({ roomIds: [rooms[1]!.id, foreignRoom.id], status: 'available' })).status).toBe(422);
    expect((await request(app).post(`/api/v1/hotels/${hotel.id}/rooms/bulk-status`).set(auth(token)).send({ roomIds: [], status: 'available' })).status).toBe(422);
  });
});

describe('guest on the TV', () => {
  it('sends the checked-in guest to the room TV and reloads it on check-in and check-out', async () => {
    const room = rooms[1]!;
    const code = (await request(app).post(`/api/v1/hotels/${hotel.id}/enrollment-codes`).set(auth(token)).send({})).body.code as string;
    const reg = (await request(app).post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId: 'stay-tv-0001' })).body as DeviceRegistrationResponse;
    await request(app).patch(`/api/v1/devices/${reg.deviceId}`).set(auth(token)).send({ roomId: room.id }).expect(200);
    const tvAuth = { Authorization: `Device ${reg.deviceId}:${reg.deviceSecret}` };
    expect(((await request(app).get('/api/v1/device/config').set(tvAuth)).body as DeviceConfig).guest).toBeNull();

    const tv = ioClient(`${url}/device`, { transports: ['websocket'], auth: { deviceId: reg.deviceId, secret: reg.deviceSecret }, reconnection: false });
    sockets.push(tv);
    await new Promise((resolve) => tv.on('registered', resolve));

    let changed = new Promise((resolve) => tv.once('configChanged', resolve));
    await request(app).post(roomUrl(room, '/check-in')).set(auth(token)).send({ guestName: 'Dita Hoxha', language: 'de' }).expect(200);
    await changed;
    expect(((await request(app).get('/api/v1/device/config').set(tvAuth)).body as DeviceConfig).guest).toEqual({ name: 'Dita Hoxha', language: 'de', departureDate: null, stayId: expect.stringMatching(/^[0-9a-f-]{36}$/), returning: false });

    await tv.emitWithAck('heartbeat', { metrics: { cpuPercent: 5 } });
    const roomView = (await request(app).get(roomUrl(room)).set(auth(token))).body as Room;
    expect(roomView.deviceCount).toBe(1);
    expect(roomView.onlineDeviceCount).toBe(1);

    changed = new Promise((resolve) => tv.once('configChanged', resolve));
    await request(app).post(roomUrl(room, '/check-out')).set(auth(token)).send().expect(200);
    await changed;
    expect(((await request(app).get('/api/v1/device/config').set(tvAuth)).body as DeviceConfig).guest).toBeNull();
    // Back again under the same name: "Welcome back", once the hotel has switched it on.
    await request(app).post(roomUrl(room, '/check-in')).set(auth(token)).send({ guestName: ' dita hoxha' }).expect(200);
    expect(((await request(app).get('/api/v1/device/config').set(tvAuth)).body as DeviceConfig).guest?.returning).toBe(false);
    const welcome = (await request(app).get(`/api/v1/hotels/${hotel.id}/welcome`).set(auth(token)).expect(200)).body as WelcomeScreen;
    await request(app)
      .put(`/api/v1/hotels/${hotel.id}/welcome`)
      .set(auth(token))
      .send({ ...welcome.settings, enabled: true, returning: { enabled: true, title: { en: 'Welcome home' }, message: { en: 'Lovely to see you again.' } } })
      .expect(200);
    const config = (await request(app).get('/api/v1/device/config').set(tvAuth)).body as DeviceConfig;
    expect(config.guest?.returning).toBe(true);
    expect(config.welcome?.returning).toEqual({ title: { en: 'Welcome home' }, message: { en: 'Lovely to see you again.' } });
    await request(app).post(roomUrl(room, '/check-out')).set(auth(token)).send().expect(200);
    // Someone else is not a returning guest.
    await request(app).post(roomUrl(room, '/check-in')).set(auth(token)).send({ guestName: 'Ana Leka' }).expect(200);
    expect(((await request(app).get('/api/v1/device/config').set(tvAuth)).body as DeviceConfig).guest?.returning).toBe(false);
    await request(app).post(roomUrl(room, '/check-out')).set(auth(token)).send().expect(200);
  });
});
