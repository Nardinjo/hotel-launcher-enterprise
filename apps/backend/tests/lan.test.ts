import request from 'supertest';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DeviceRegistrationResponse, Hotel, LanStatus } from '@hle/shared';
import { db } from '../src/database/knex.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
let relay: DeviceRegistrationResponse;
let other: DeviceRegistrationResponse;

const deviceAuth = (tv: DeviceRegistrationResponse) => ({ Authorization: `Device ${tv.deviceId}:${tv.deviceSecret}` });
const report = (body: object, tv = relay) => request(app).post('/api/v1/device/lan/report').set(deviceAuth(tv)).send(body);
const status = () => request(app).get(`/api/v1/devices/${relay.deviceId}/lan`).set(auth(token)).expect(200).then((r) => r.body as LanStatus);

async function register(hardwareId: string) {
  const code = (await request(app).post(`/api/v1/hotels/${hotel.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  return (await request(app).post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId }).expect(201)).body as DeviceRegistrationResponse;
}

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotel = (await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'LAN-01', name: 'Lan Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  relay = await register('lan-relay-0001');
  other = await register('lan-other-0002');
  await db('devices').where({ id: other.deviceId }).update({ ip_address: '192.168.7.20' });
});

describe('TVs found through another TV', () => {
  it('is empty before the TV scanned', async () => {
    expect(await status()).toEqual({ scannedAt: null, ownIp: null, tvs: [], installs: [] });
  });

  it('matches found addresses to added and waiting TVs, and tracks installs', async () => {
    await request(app).post('/api/v1/device/pairing').send({ hardwareId: 'lan-waiting-0003', model: 'CHiQ TV', ipAddress: '192.168.7.30' }).expect(201);
    await report({ scan: { ownIp: '192.168.7.10', ips: ['192.168.7.30', '192.168.7.20', '192.168.7.10', '192.168.7.40'] } }).expect(204);
    await report({ install: { ip: '192.168.7.40', state: 'waiting_allow', message: 'Press OK on the TV' } }).expect(204);

    const s = await status();
    expect(s.ownIp).toBe('192.168.7.10');
    expect(s.tvs.map((t) => t.ip)).toEqual(['192.168.7.20', '192.168.7.30', '192.168.7.40']);
    expect(s.tvs[0]!.device?.id).toBe(other.deviceId);
    expect(s.tvs[1]!.pending?.model).toBe('CHiQ TV');
    expect(s.tvs[2]).toMatchObject({ device: null, pending: null });
    expect(s.installs).toEqual([expect.objectContaining({ ip: '192.168.7.40', state: 'waiting_allow', message: 'Press OK on the TV' })]);
  });

  it('accepts only hotel network addresses', async () => {
    await report({ scan: { ownIp: '192.168.7.10', ips: ['77.216.148.197'] } }).expect(422);
    await report({ install: { ip: '8.8.8.8', state: 'done' } }).expect(422);
    await report({ install: { ip: '192.168.7.40', state: 'exploded' } }).expect(422);
    const one = { deviceIds: [relay.deviceId] };
    const send = (body: object) => request(app).post('/api/v1/commands').set(auth(token)).send(body);
    expect((await send({ type: 'lan_install', payload: { ip: '77.216.148.197' }, target: one })).status).toBe(422);
    expect((await send({ type: 'lan_install', payload: { ip: '192.168.7.40' }, target: one })).status).toBe(201);
    expect((await send({ type: 'lan_scan', target: one })).status).toBe(201);
  });

  it('needs device credentials and the right to see the TV', async () => {
    await request(app).post('/api/v1/device/lan/report').send({}).expect(401);
    await request(app).get(`/api/v1/devices/${relay.deviceId}/lan`).expect(401);
    await request(app).get('/api/v1/devices/00000000-0000-4000-8000-000000000000/lan').set(auth(token)).expect(404);
  });
});
