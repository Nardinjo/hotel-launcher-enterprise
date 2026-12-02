import { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandBatch, CommandMessage, CommandResultMessage, Device, DeviceCommand, DeviceRegistrationResponse, Hotel, Paginated } from '@hle/shared';
import { db } from '../src/database/knex.js';
import { CommandConnectionLost, commandService, normalizeResult } from '../src/services/command.service.js';
import { createSocketServer } from '../src/socket/index.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
const httpServer = createServer();
let url = '';
let closeSockets: () => Promise<void>;
const sockets: Socket[] = [];
const tvs: DeviceRegistrationResponse[] = [];

async function register(hotelId: string, hardwareId: string) {
  const code = (await request(app).post(`/api/v1/hotels/${hotelId}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  return (await request(app).post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId }).expect(201)).body as DeviceRegistrationResponse;
}

/** A simulated TV that answers commands with `answer`, recording what it received. */
function connect(reg: DeviceRegistrationResponse, answer: (m: CommandMessage) => CommandResultMessage | null = () => ({ status: 'succeeded' })) {
  const received: CommandMessage[] = [];
  const s = ioClient(`${url}/device`, { transports: ['websocket'], auth: { deviceId: reg.deviceId, secret: reg.deviceSecret }, reconnection: false });
  sockets.push(s);
  s.on('command', (m: CommandMessage, ack: (r: CommandResultMessage) => void) => {
    received.push(m);
    const r = answer(m);
    if (r) ack(r);
  });
  const ready = new Promise<void>((resolve, reject) => {
    s.on('registered', () => resolve());
    s.on('connect_error', reject);
  });
  return { socket: s, received, ready };
}

const send = (body: Record<string, unknown>, t = token) => request(app).post('/api/v1/commands').set(auth(t)).send(body);
const batch = (id: string) => request(app).get(`/api/v1/commands/${id}`).set(auth(token)).expect(200).then((r) => r.body as CommandBatch);
async function until(check: () => Promise<boolean>, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Timed out');
}

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  httpServer.on('request', app);
  closeSockets = createSocketServer(httpServer).close;
  await new Promise<void>((r) => httpServer.listen(0, r));
  url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  hotel = (await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'CMD-01', name: 'Command Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  for (let i = 0; i < 4; i++) tvs.push(await register(hotel.id, `cmd-tv-000${i}`));
});

afterAll(async () => {
  sockets.forEach((s) => s.close());
  await closeSockets();
});

describe('command validation', () => {
  it('checks type, payload, target and permissions', async () => {
    const one = { deviceIds: [tvs[0]!.deviceId] };
    expect((await send({ type: 'self_destruct', target: one })).status).toBe(422);
    expect((await send({ type: 'set_volume', target: one })).status).toBe(422);
    expect((await send({ type: 'set_volume', payload: { level: 101 }, target: one })).status).toBe(422);
    expect((await send({ type: 'launch_app', payload: { packageName: 'not a package' }, target: one })).status).toBe(422);
    expect((await send({ type: 'reboot', payload: { force: true }, target: one })).status).toBe(422);
    expect((await send({ type: 'reboot', target: one, ttlMinutes: 0 })).status).toBe(422);
    expect((await send({ type: 'reboot', target: { deviceIds: ['00000000-0000-4000-8000-000000000000'] } })).status).toBe(422);
    expect((await send({ type: 'reboot', target: { hotelId: hotel.id, tag: 'nobody-has-this' } })).status).toBe(422);

    const roles = (await request(app).get('/api/v1/roles').set(auth(token))).body.data as { id: string; key: string }[];
    await request(app)
      .post('/api/v1/users')
      .set(auth(token))
      .send({ email: 'cmd-manager@hotel.test', fullName: 'Manager', password: 'Strong-Password-9', roleIds: [roles.find((r) => r.key === 'hotel_admin')!.id], mustChangePassword: false })
      .expect(201);
    const manager = (await login(app, 'cmd-manager@hotel.test', 'Strong-Password-9')).accessToken;
    expect((await send({ type: 'clear_app_data', payload: { packageName: 'com.netflix.ninja' }, target: one }, manager)).status).toBe(403);
    const ok = await send({ type: 'mute', target: one }, manager);
    expect(ok.status).toBe(201);
  });

  it('treats malformed answers from a TV as failures', () => {
    expect(normalizeResult({ status: 'succeeded' })).toEqual({ status: 'succeeded', message: null });
    expect(normalizeResult({ status: 'failed', code: 'NOT_DEVICE_OWNER', message: 'Needs device owner' })).toEqual({ status: 'failed', message: 'NOT_DEVICE_OWNER: Needs device owner' });
    expect(normalizeResult('yes').status).toBe('failed');
    expect(normalizeResult({ status: 'done' }).status).toBe('failed');
  });
});

describe('delivery', () => {
  it('delivers immediately to a connected TV and records its answer', async () => {
    const tv = connect(tvs[1]!, (m) => (m.type === 'set_volume' ? { status: 'succeeded', message: `Volume ${String(m.payload.level)}%` } : { status: 'failed', code: 'UNSUPPORTED', message: 'Not on this TV' }));
    await tv.ready;
    const res = await send({ type: 'set_volume', payload: { level: 30 }, target: { deviceIds: [tvs[1]!.deviceId] } });
    expect(res.status).toBe(201);
    const created = res.body as CommandBatch;
    expect(created).toMatchObject({ type: 'set_volume', payload: { level: 30 }, total: 1, targetLabel: '1 TV', hotelId: hotel.id });
    await until(async () => (await batch(created.id)).counts.succeeded === 1);
    expect(tv.received).toEqual([{ id: expect.any(String), type: 'set_volume', payload: { level: 30 } }]);
    const rows = (await request(app).get(`/api/v1/commands/${created.id}/devices`).set(auth(token)).expect(200)).body as Paginated<DeviceCommand>;
    expect(rows.data[0]).toMatchObject({ status: 'succeeded', message: 'Volume 30%', deviceId: tvs[1]!.deviceId });
    expect(rows.data[0]!.sentAt).not.toBeNull();

    const failed = (await send({ type: 'screen_off', target: { deviceIds: [tvs[1]!.deviceId] } })).body as CommandBatch;
    await until(async () => (await batch(failed.id)).counts.failed === 1);
    const history = (await request(app).get(`/api/v1/devices/${tvs[1]!.deviceId}/commands`).set(auth(token)).expect(200)).body as Paginated<DeviceCommand>;
    expect(history.data.map((c) => [c.type, c.status, c.message])).toEqual([
      ['screen_off', 'failed', 'UNSUPPORTED: Not on this TV'],
      ['set_volume', 'succeeded', 'Volume 30%'],
    ]);
  });

  it('queues commands for an offline TV and delivers them in order when it connects', async () => {
    const id = tvs[2]!.deviceId;
    const first = (await send({ type: 'unmute', target: { deviceIds: [id] } }).expect(201)).body as CommandBatch;
    const second = (await send({ type: 'launch_app', payload: { packageName: 'com.google.android.youtube.tv' }, target: { deviceIds: [id] } }).expect(201)).body as CommandBatch;
    expect((await batch(first.id)).counts.queued).toBe(1);
    const tv = connect(tvs[2]!);
    await tv.ready;
    await until(async () => (await batch(second.id)).counts.succeeded === 1);
    expect(tv.received.map((m) => m.type)).toEqual(['unmute', 'launch_app']);
    expect((await batch(first.id)).counts.succeeded).toBe(1);
  });

  it('targets a hotel by tag and online state', async () => {
    await request(app).put(`/api/v1/devices/${tvs[1]!.deviceId}/tags`).set(auth(token)).send({ tags: ['lobby'] }).expect(200);
    await request(app).put(`/api/v1/devices/${tvs[3]!.deviceId}/tags`).set(auth(token)).send({ tags: ['lobby'] }).expect(200);
    const tagged = (await send({ type: 'go_home', target: { hotelId: hotel.id, tag: 'lobby' } }).expect(201)).body as CommandBatch;
    expect(tagged).toMatchObject({ total: 2, targetLabel: 'Command Hotel · tag lobby' });
    for (const s of sockets) await s.emitWithAck('heartbeat', { managementMode: 'device_owner', metrics: { cpuPercent: 5 } });
    const online = (await send({ type: 'reload_config', target: { hotelId: hotel.id, onlineOnly: true } }).expect(201)).body as CommandBatch;
    expect(online.total).toBe(2);
    const device = (await request(app).get(`/api/v1/devices/${tvs[1]!.deviceId}`).set(auth(token))).body as Device;
    expect(device.managementMode).toBe('device_owner');
    const statuses = (await request(app).get('/api/v1/devices').query({ hotelId: hotel.id, pageSize: 50 }).set(auth(token))).body as Paginated<Device>;
    expect(online.total).toBe(statuses.data.filter((d) => d.status !== 'offline').length);
  });

  it('sends a command at most once even when deliveries race, and fails it if the TV does not answer', async () => {
    const id = tvs[3]!.deviceId;
    const created = (await send({ type: 'reboot', target: { deviceIds: [id] } }).expect(201)).body as CommandBatch;
    let calls = 0;
    const silent = async () => {
      calls++;
      throw new Error('timeout');
    };
    await Promise.all([commandService.deliverPending(id, silent), commandService.deliverPending(id, silent)]);
    // The go_home from the tag test is also queued for this TV.
    expect(calls).toBe(2);
    const b = await batch(created.id);
    expect(b.counts.failed).toBe(1);
    const rows = (await request(app).get(`/api/v1/commands/${created.id}/devices`).set(auth(token))).body as Paginated<DeviceCommand>;
    expect(rows.data[0]!.message).toMatch(/did not answer in time/);
  });

  it('sends safe commands again when the TV drops its connection before answering, never a restart', async () => {
    const reg = await register(hotel.id, 'cmd-tv-0077');
    const mute = (await send({ type: 'mute', target: { deviceIds: [reg.deviceId] } }).expect(201)).body as CommandBatch;
    const reboot = (await send({ type: 'reboot', target: { deviceIds: [reg.deviceId] } }).expect(201)).body as CommandBatch;
    const sent: string[] = [];
    const dropped = async (m: CommandMessage): Promise<CommandResultMessage> => {
      sent.push(m.type);
      throw new CommandConnectionLost('gone');
    };
    await commandService.deliverPending(reg.deviceId, dropped);
    // The connection is gone, so the restart behind the mute is not even tried.
    expect(sent).toEqual(['mute']);
    expect((await batch(mute.id)).counts).toMatchObject({ queued: 1, failed: 0 });

    // The TV is back: the mute goes out again; the restart goes out once and, lost too, fails.
    await commandService.deliverPending(reg.deviceId, async (m) => {
      sent.push(m.type);
      if (m.type === 'reboot') throw new CommandConnectionLost('gone again');
      return { status: 'succeeded' };
    });
    expect(sent).toEqual(['mute', 'mute', 'reboot']);
    expect((await batch(mute.id)).counts.succeeded).toBe(1);
    expect((await batch(reboot.id)).counts.failed).toBe(1);
    const rows = (await request(app).get(`/api/v1/commands/${reboot.id}/devices`).set(auth(token))).body as Paginated<DeviceCommand>;
    expect(rows.data[0]!.message).toMatch(/lost its connection before answering/);
  });

  it('expires and cancels commands that were never delivered', async () => {
    const offline = await register(hotel.id, 'cmd-tv-0099');
    const toExpire = (await send({ type: 'mute', target: { deviceIds: [offline.deviceId] }, ttlMinutes: 1 }).expect(201)).body as CommandBatch;
    await db('device_commands').where({ batch_id: toExpire.id }).update({ expires_at: new Date(Date.now() - 1000).toISOString() });
    expect(await commandService.expireDue()).toBeGreaterThanOrEqual(1);
    expect((await batch(toExpire.id)).counts.expired).toBe(1);

    const toCancel = (await send({ type: 'unmute', target: { deviceIds: [offline.deviceId] } }).expect(201)).body as CommandBatch;
    const cancelled = (await request(app).post(`/api/v1/commands/${toCancel.id}/cancel`).set(auth(token)).expect(200)).body as CommandBatch;
    expect(cancelled.counts).toMatchObject({ cancelled: 1, queued: 0 });

    const tv = connect(offline);
    await tv.ready;
    await new Promise((r) => setTimeout(r, 300));
    expect(tv.received).toEqual([]);

    const list = (await request(app).get('/api/v1/commands').query({ hotelId: hotel.id, pageSize: 50 }).set(auth(token)).expect(200)).body as Paginated<CommandBatch>;
    expect(list.data[0]!.id).toBe(toCancel.id);
    const audit = (await request(app).get('/api/v1/audit-logs').query({ action: 'device.command', pageSize: 100 }).set(auth(token))).body as Paginated<{ entityId: string }>;
    expect(audit.data.map((a) => a.entityId)).toContain(toCancel.id);
  });
});
