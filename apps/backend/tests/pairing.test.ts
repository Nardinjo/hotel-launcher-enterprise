import request from 'supertest';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Device, DeviceConfig, Hotel, PairingAnnounceResponse, PendingDevice, Room } from '@hle/shared';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
let otherHotel: Hotel;
let room: Room;

const facts = { manufacturer: 'Sony', model: 'KD-43X80L', androidVersion: '12', sdkInt: 31, launcherVersion: '1.0.0', launcherVersionCode: 1000099, serial: 'SN-PAIR-1' };
const announce = (hardwareId: string, extra: Record<string, unknown> = {}) =>
  request(app).post('/api/v1/device/pairing').send({ hardwareId, ...facts, ...extra }).expect(201).then((r) => r.body as PairingAnnounceResponse);
const poll = (p: PairingAnnounceResponse, secret = p.pendingSecret) => request(app).get('/api/v1/device/pairing').set('authorization', `Pending ${p.pendingId}:${secret}`);
const pendingList = () => request(app).get('/api/v1/pending-devices').set(auth(token)).expect(200).then((r) => r.body.data as PendingDevice[]);

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotel = (await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'PAIR-01', name: 'Pairing Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  otherHotel = (await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'PAIR-02', name: 'Other Pairing Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  room = (await request(app).post(`/api/v1/hotels/${hotel.id}/rooms`).set(auth(token)).send({ number: '204' }).expect(201)).body as Room;
});

describe('Adding TVs without codes', () => {
  it('lists a new TV as waiting, with no access to anything until it is added', async () => {
    const tv = await announce('pair-tv-0001');
    expect(tv.pairingCode).toMatch(/^[2-9A-Z]{3}-[2-9A-Z]{3}$/);
    expect((await poll(tv).expect(200)).body).toEqual({ status: 'pending', pairingCode: tv.pairingCode });

    // Its secret is not a device credential yet.
    await request(app).get('/api/v1/device/config').set('authorization', `Device ${tv.pendingId}:${tv.pendingSecret}`).expect(401);

    const waiting = (await pendingList()).find((p) => p.id === tv.pendingId)!;
    expect(waiting).toMatchObject({ pairingCode: tv.pairingCode, hardwareId: 'pair-tv-0001', model: 'KD-43X80L', serial: 'SN-PAIR-1', online: true, knownDevice: null });
    expect(waiting.ipAddress).not.toBe('');
  });

  it('shows the network address the TV reports', async () => {
    const tv = await announce('pair-tv-0009', { ipAddress: '192.168.20.31' });
    expect((await pendingList()).find((p) => p.id === tv.pendingId)?.ipAddress).toBe('192.168.20.31');
    await request(app).post('/api/v1/device/pairing').send({ hardwareId: 'pair-tv-0010', ipAddress: '<script>' }).expect(422);
  });

  it('keeps a waiting TV\'s address current when the router gives it another one', async () => {
    const tv = await announce('pair-tv-0012', { ipAddress: '192.168.1.50' });
    await poll(tv).query({ ipAddress: '192.168.1.63' }).expect(200);
    expect((await pendingList()).find((p) => p.id === tv.pendingId)?.ipAddress).toBe('192.168.1.63');
    // Older launchers poll without it, and junk is ignored: the address stays.
    await poll(tv).expect(200);
    await poll(tv).query({ ipAddress: '<script>' }).expect(200);
    expect((await pendingList()).find((p) => p.id === tv.pendingId)?.ipAddress).toBe('192.168.1.63');
  });

  it('marks TVs that reach the server from the same internet address as the viewer', async () => {
    // Tests talk to the API over loopback, so the TV and the browser share an address here.
    const tv = await announce('pair-tv-0011', { ipAddress: '192.168.1.101' });
    const listed = (await pendingList()).find((p) => p.id === tv.pendingId)!;
    expect(listed).toMatchObject({ ipAddress: '192.168.1.101', sameNetwork: true });
  });

  it('refuses wrong or missing pending credentials', async () => {
    const tv = await announce('pair-tv-0002');
    expect((await poll(tv, 'wrong-secret').expect(401)).body.error.code).toBe('PAIRING_UNKNOWN');
    await request(app).get('/api/v1/device/pairing').expect(401);
    await request(app).get('/api/v1/device/pairing').set('authorization', 'Pending not-a-uuid:x').expect(401);
  });

  it('adds a waiting TV to a hotel and room; the TV then signs in with the secret it already has', async () => {
    const tv = await announce('pair-tv-0003');
    const res = await request(app).post(`/api/v1/pending-devices/${tv.pendingId}/claim`).set(auth(token)).send({ hotelId: hotel.id, roomId: room.id }).expect(200);
    const device = res.body as Device;
    expect(device).toMatchObject({ hotelId: hotel.id, roomId: room.id, roomNumber: '204', name: 'Room 204', model: 'KD-43X80L', hardwareId: 'pair-tv-0003' });

    expect((await poll(tv).expect(200)).body).toEqual({ status: 'claimed', deviceId: device.id, hotelId: hotel.id, hotelName: 'Pairing Hotel' });
    const config = (await request(app).get('/api/v1/device/config').set('authorization', `Device ${device.id}:${tv.pendingSecret}`).expect(200)).body as DeviceConfig;
    expect(config.hotel?.name).toBe('Pairing Hotel');
    expect(config.room?.number).toBe('204');

    // No longer waiting, and cannot be added twice.
    expect((await pendingList()).some((p) => p.id === tv.pendingId)).toBe(false);
    await request(app).post(`/api/v1/pending-devices/${tv.pendingId}/claim`).set(auth(token)).send({ hotelId: hotel.id }).expect(404);

    const audit = await request(app).get('/api/v1/audit-logs').query({ action: 'device.claim' }).set(auth(token)).expect(200);
    expect(audit.body.data.some((e: { entityId: string }) => e.entityId === device.id)).toBe(true);
  });

  it('checks the room belongs to the chosen hotel', async () => {
    const tv = await announce('pair-tv-0004');
    await request(app).post(`/api/v1/pending-devices/${tv.pendingId}/claim`).set(auth(token)).send({ hotelId: otherHotel.id, roomId: room.id }).expect(422);
    await request(app).post(`/api/v1/pending-devices/${tv.pendingId}/claim`).set(auth(token)).send({ hotelId: '00000000-0000-4000-8000-000000000000' }).expect(404);
  });

  it('re-adds a TV that was added before: same TV, history kept, old secret stops working', async () => {
    const first = await announce('pair-tv-0005');
    const device = (await request(app).post(`/api/v1/pending-devices/${first.pendingId}/claim`).set(auth(token)).send({ hotelId: hotel.id, name: 'Lobby TV' }).expect(200)).body as Device;

    // Factory reset: the TV forgets its credentials and announces itself again.
    const again = await announce('pair-tv-0005');
    const waiting = (await pendingList()).find((p) => p.id === again.pendingId)!;
    expect(waiting.knownDevice).toMatchObject({ id: device.id, name: 'Lobby TV', hotelName: 'Pairing Hotel' });

    const moved = (await request(app).post(`/api/v1/pending-devices/${again.pendingId}/claim`).set(auth(token)).send({ hotelId: otherHotel.id }).expect(200)).body as Device;
    expect(moved).toMatchObject({ id: device.id, name: 'Lobby TV', hotelId: otherHotel.id, roomId: null });
    await request(app).get('/api/v1/device/config').set('authorization', `Device ${device.id}:${first.pendingSecret}`).expect(401);
    await request(app).get('/api/v1/device/config').set('authorization', `Device ${device.id}:${again.pendingSecret}`).expect(200);

    const history = (await request(app).get(`/api/v1/devices/${device.id}/history`).set(auth(token)).expect(200)).body as { events: { type: string }[] };
    expect(history.events.map((e) => e.type)).toEqual(expect.arrayContaining(['registered', 're_enrolled']));
  });

  it('dismisses a waiting TV; it must announce itself again', async () => {
    const tv = await announce('pair-tv-0006');
    await request(app).delete(`/api/v1/pending-devices/${tv.pendingId}`).set(auth(token)).expect(204);
    await poll(tv).expect(401);
    expect((await pendingList()).some((p) => p.id === tv.pendingId)).toBe(false);
  });

  it('keeps a TV that is still polling when the same hardware id announces again', async () => {
    const real = await announce('pair-tv-0007');
    const second = await announce('pair-tv-0007');
    await poll(real).expect(200);
    const ids = (await pendingList()).filter((p) => p.hardwareId === 'pair-tv-0007').map((p) => p.id);
    expect(ids.sort()).toEqual([real.pendingId, second.pendingId].sort());
  });

  it('deletes a hotel together with its TVs when asked; a TV still switched on can then be added again', async () => {
    const doomed = (await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'PAIR-DEL', name: 'Closing Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
    const first = await announce('pair-tv-0011');
    const device = (await request(app).post(`/api/v1/pending-devices/${first.pendingId}/claim`).set(auth(token)).send({ hotelId: doomed.id }).expect(200)).body as Device;

    // Without asking, a hotel with TVs is kept.
    await request(app).delete(`/api/v1/hotels/${doomed.id}`).set(auth(token)).expect(409);
    await request(app).delete(`/api/v1/hotels/${doomed.id}`).query({ removeTvs: 'true' }).set(auth(token)).expect(204);
    await request(app).get(`/api/v1/devices/${device.id}`).set(auth(token)).expect(404);
    await request(app).get('/api/v1/device/config').set('authorization', `Device ${device.id}:${first.pendingSecret}`).expect(401);

    // The TV asks again and shows up as waiting.
    const again = await announce('pair-tv-0011');
    const waiting = (await pendingList()).find((p) => p.id === again.pendingId)!;
    expect(waiting.knownDevice).toBeNull();
  });

  it('only lets staff who can update TVs see and add waiting TVs, and only to their hotels', async () => {
    const tv = await announce('pair-tv-0008');
    const email = 'scoped-installer@hotel.test';
    const password = 'Scoped-Installer-2026!';
    const roles = (await request(app).get('/api/v1/roles').set(auth(token)).expect(200)).body.data as { id: string; permissions: string[] }[];
    const role = roles.find((r) => r.permissions.includes('devices.update') && !r.permissions.includes('users.create')) ?? roles[0]!;
    await request(app)
      .post('/api/v1/users')
      .set(auth(token))
      .send({ fullName: 'Installer', email, password, roleIds: [role.id], allHotels: false, hotelIds: [hotel.id], mustChangePassword: false })
      .expect(201);
    const scoped = (await login(app, email, password)).accessToken;
    await request(app).post(`/api/v1/pending-devices/${tv.pendingId}/claim`).set(auth(scoped)).send({ hotelId: otherHotel.id }).expect(404);
    await request(app).post(`/api/v1/pending-devices/${tv.pendingId}/claim`).set(auth(scoped)).send({ hotelId: hotel.id }).expect(200);
  });
});
