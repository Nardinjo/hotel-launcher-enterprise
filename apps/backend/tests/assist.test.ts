import { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ASSIST_CONSENT_SECONDS, ASSIST_MAX_MINUTES, type AssistFrameEvent, type AssistScreenshot, type AssistSession, type DeviceRegistrationResponse, type Hotel } from '@hle/shared';
import { db } from '../src/database/knex.js';
import { assistService, expiredReason } from '../src/services/assist.service.js';
import { createSocketServer } from '../src/socket/index.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
let otherHotel: Hotel;
let roomId: string;
const httpServer = createServer();
let url = '';
let closeSockets: () => Promise<void>;
const sockets: Socket[] = [];
const api = () => request(app);

const next = <T>(socket: Socket, event: string, predicate: (p: T) => boolean = () => true, timeoutMs = 4000) =>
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

/** A simulated TV that records what it is asked and answers like the launcher. */
interface FakeTv {
  socket: Socket;
  reg: DeviceRegistrationResponse;
  starts: { sessionId: string; staffName: string; needsConsent: boolean }[];
  keys: string[];
  ends: { sessionId: string; reason: string }[];
  screenshots: { staffName: string }[];
}

async function enroll(h: Hotel, hardwareId: string): Promise<DeviceRegistrationResponse> {
  const code = (await api().post(`/api/v1/hotels/${h.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  return (await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId }).expect(201)).body as DeviceRegistrationResponse;
}

const SCREEN_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7, 0xff, 0xd9]);
let screenshotAnswer: Record<string, unknown> = { ok: true, image: SCREEN_JPEG.toString('base64'), width: 1280, height: 720, reach: 'full' };

function connectTv(reg: DeviceRegistrationResponse, startAnswer: { ok: boolean; error?: string } = { ok: true }): Promise<FakeTv> {
  const socket = ioClient(`${url}/device`, { transports: ['websocket'], auth: { deviceId: reg.deviceId, secret: reg.deviceSecret }, reconnection: false });
  sockets.push(socket);
  const tv: FakeTv = { socket, reg, starts: [], keys: [], ends: [], screenshots: [] };
  socket.on('assistStart', (m: FakeTv['starts'][number], ack: (r: unknown) => void) => {
    tv.starts.push(m);
    ack(startAnswer);
  });
  socket.on('assistKey', (m: { key: string }, ack: (r: unknown) => void) => {
    tv.keys.push(m.key);
    ack(m.key === 'channel_up' ? { ok: false, error: 'Not available in com.example.app' } : { ok: true });
  });
  socket.on('assistEnd', (m: FakeTv['ends'][number]) => tv.ends.push(m));
  socket.on('assistScreenshot', (m: { staffName: string }, ack: (r: unknown) => void) => {
    tv.screenshots.push(m);
    ack(screenshotAnswer);
  });
  socket.on('assistLogs', (_m: unknown, ack: (r: unknown) => void) => ack({ ok: true, text: '11-28 18:00:00.000 I FleetConnection: connected\n' }));
  return new Promise((resolve, reject) => {
    socket.on('registered', () => resolve(tv));
    socket.on('connect_error', reject);
  });
}

function connectAdmin(accessToken: string): Promise<Socket> {
  const socket = ioClient(`${url}/admin`, { transports: ['websocket'], auth: { token: accessToken }, reconnection: false });
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}

const screenshot = (deviceId: string, as = token) => api().post('/api/v1/assist/screenshot').set(auth(as)).send({ deviceId });
const start = (deviceId: string, as = token) => api().post('/api/v1/assist/sessions').set(auth(as)).send({ deviceId });
const session = async (id: string) => (await api().get(`/api/v1/assist/sessions/${id}`).set(auth(token)).expect(200)).body as AssistSession;
const until = async (fn: () => Promise<boolean> | boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error('Timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  httpServer.on('request', app);
  closeSockets = createSocketServer(httpServer).close;
  await new Promise<void>((r) => httpServer.listen(0, r));
  url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  hotel = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'AST-A', name: 'Assist Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  otherHotel = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'AST-B', name: 'Other Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  roomId = (await api().post(`/api/v1/hotels/${hotel.id}/rooms`).set(auth(token)).send({ number: '305' }).expect(201)).body.id as string;
});

afterAll(async () => {
  sockets.forEach((s) => s.close());
  await closeSockets();
});

describe('Session limits', () => {
  it('ends unanswered prompts and long sessions', () => {
    const t0 = Date.parse('2026-11-28T10:00:00Z');
    const at = (seconds: number) => t0 + seconds * 1000;
    const s = (status: string) => ({ status, startedAt: new Date(t0).toISOString() });
    expect(expiredReason(s('waiting_consent'), at(ASSIST_CONSENT_SECONDS))).toBeNull();
    expect(expiredReason(s('waiting_consent'), at(ASSIST_CONSENT_SECONDS + 16))).toBe('consent_timeout');
    expect(expiredReason(s('active'), at(ASSIST_MAX_MINUTES * 60 - 1))).toBeNull();
    expect(expiredReason(s('active'), at(ASSIST_MAX_MINUTES * 60 + 1))).toBe('time_limit');
  });
});

describe('Remote assistance', () => {
  it('needs the TV online and refuses what the TV refuses', async () => {
    const reg = await enroll(hotel, 'assist-tv-offline-01');
    expect((await start(reg.deviceId)).body.error.message).toBe('The TV is offline, so it cannot be reached right now');
    const tv = await connectTv(reg, { ok: false, error: 'Remote assistance is turned off on this TV' });
    const res = await start(reg.deviceId);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Remote assistance is turned off on this TV');
    expect(tv.starts).toHaveLength(1);
    const list = (await api().get('/api/v1/assist/sessions').query({ deviceId: reg.deviceId }).set(auth(token)).expect(200)).body.data as AssistSession[];
    expect(list[0]).toMatchObject({ status: 'ended', endReason: 'tv_unreachable' });
  });

  it('shows the screen, presses keys, collects logs and ends', async () => {
    const reg = await enroll(hotel, 'assist-tv-free-0001');
    const tv = await connectTv(reg);
    const s = (await start(reg.deviceId).expect(201)).body as AssistSession;
    expect(s).toMatchObject({ status: 'active', consent: 'not_needed', startedBy: ADMIN.fullName, deviceId: reg.deviceId, hotelName: 'Assist Hotel' });
    expect(tv.starts[0]).toMatchObject({ sessionId: s.id, staffName: ADMIN.fullName, needsConsent: false });
    // Starting again returns the same session to the same person.
    expect(((await start(reg.deviceId).expect(201)).body as AssistSession).id).toBe(s.id);

    const admin = await connectAdmin(token);
    const joined = next<AssistSession>(admin, 'assist:session');
    expect(await admin.emitWithAck('assist:join', { sessionId: s.id })).toEqual({ ok: true });
    expect((await joined).id).toBe(s.id);

    const frame = next<AssistFrameEvent>(admin, 'assist:frame');
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
    tv.socket.emit('assistFrame', { sessionId: s.id, image: jpeg, width: 1280, height: 720 });
    const got = await frame;
    expect(Buffer.from(got.image as ArrayBuffer).equals(jpeg)).toBe(true);
    expect(got).toMatchObject({ sessionId: s.id, width: 1280, height: 720 });

    const stateSeen = next<AssistSession>(admin, 'assist:session', (x) => x.capabilities !== null);
    tv.socket.emit('assistState', { sessionId: s.id, screen: 'launcher', keys: 'full', foregroundApp: 'com.hle.launcher' });
    expect((await stateSeen).capabilities).toEqual({ screen: 'launcher', keys: 'full', foregroundApp: 'com.hle.launcher' });

    expect(await admin.emitWithAck('assist:key', { sessionId: s.id, key: 'down' })).toEqual({ ok: true });
    expect(await admin.emitWithAck('assist:key', { sessionId: s.id, key: 'ok' })).toEqual({ ok: true });
    expect(await admin.emitWithAck('assist:key', { sessionId: s.id, key: 'channel_up' })).toEqual({ ok: false, error: 'Not available in com.example.app' });
    expect(await admin.emitWithAck('assist:key', { sessionId: s.id, key: 'reboot' })).toEqual({ ok: false, error: 'Invalid key' });
    expect(tv.keys).toEqual(['down', 'ok', 'channel_up']);
    expect((await session(s.id)).keyCount).toBe(2);

    const withLogs = (await api().post(`/api/v1/assist/sessions/${s.id}/logs`).set(auth(token)).expect(200)).body as AssistSession;
    expect(withLogs.logsBytes).toBeGreaterThan(10);
    const file = await api().get(`/api/v1/assist/sessions/${s.id}/logs`).set(auth(token)).expect(200);
    expect(file.headers['content-disposition']).toMatch(/^attachment; filename="tv-logs-Android_TV-/);
    expect(file.text).toContain('FleetConnection: connected');

    const ended = next<AssistSession>(admin, 'assist:session', (x) => x.status === 'ended');
    await api().post(`/api/v1/assist/sessions/${s.id}/end`).set(auth(token)).expect(200);
    expect((await ended).endReason).toBe('ended_by_staff');
    await until(() => tv.ends.length === 1);
    expect(tv.ends[0]).toEqual({ sessionId: s.id, reason: 'ended_by_staff' });
    expect(await admin.emitWithAck('assist:key', { sessionId: s.id, key: 'up' })).toEqual({ ok: false, error: 'The session has ended' });
    expect((await api().post(`/api/v1/assist/sessions/${s.id}/end`).set(auth(token))).status).toBe(409);
  });

  it('asks the guest first when the room is occupied', async () => {
    const reg = await enroll(hotel, 'assist-tv-room-0305');
    await api().patch(`/api/v1/devices/${reg.deviceId}`).set(auth(token)).send({ roomId }).expect(200);
    await db('rooms').where({ id: roomId }).update({ occupied: true });
    const tv = await connectTv(reg);
    const s = (await start(reg.deviceId).expect(201)).body as AssistSession;
    expect(s).toMatchObject({ status: 'waiting_consent', consent: 'pending', roomNumber: '305' });
    expect(tv.starts[0]!.needsConsent).toBe(true);

    const admin = await connectAdmin(token);
    await admin.emitWithAck('assist:join', { sessionId: s.id });
    expect(await admin.emitWithAck('assist:key', { sessionId: s.id, key: 'down' })).toEqual({ ok: false, error: 'Waiting for the guest to allow it' });
    expect(assistService.frame(reg.deviceId, s.id, Buffer.from([1, 2, 3]), 10, 10)).toBe(false);

    const live = next<AssistSession>(admin, 'assist:session', (x) => x.status === 'active');
    tv.socket.emit('assistConsent', { sessionId: s.id, granted: true });
    expect((await live).consent).toBe('granted');
    expect(assistService.frame(reg.deviceId, s.id, Buffer.from([1, 2, 3]), 10, 10)).toBe(true);

    // The TV disconnecting ends the session.
    const gone = next<AssistSession>(admin, 'assist:session', (x) => x.status === 'ended');
    tv.socket.close();
    expect((await gone).endReason).toBe('tv_disconnected');

    // The same guest is not asked again.
    const tv2 = await connectTv(reg);
    const again = (await start(reg.deviceId).expect(201)).body as AssistSession;
    expect(again).toMatchObject({ status: 'active', consent: 'granted_earlier' });
    expect(tv2.starts.at(-1)!.needsConsent).toBe(false);
    await api().post(`/api/v1/assist/sessions/${again.id}/end`).set(auth(token)).expect(200);

    // A new guest is asked again; a declined prompt ends the session.
    const rooms = `/api/v1/hotels/${hotel.id}/rooms/${roomId}`;
    await api().post(`${rooms}/check-in`).set(auth(token)).send({ guestName: 'Ana Guest' }).expect((r) => expect(r.status).toBeLessThan(300));
    const s2 = (await start(reg.deviceId).expect(201)).body as AssistSession;
    expect(s2).toMatchObject({ status: 'waiting_consent', consent: 'pending' });
    tv2.socket.emit('assistConsent', { sessionId: s2.id, granted: false });
    await until(async () => (await session(s2.id)).status === 'ended');
    expect(await session(s2.id)).toMatchObject({ consent: 'declined', endReason: 'declined' });
    // Declining is not remembered: the next session asks again.
    const s3 = (await start(reg.deviceId).expect(201)).body as AssistSession;
    expect(s3.status).toBe('waiting_consent');
    tv2.socket.emit('assistConsent', { sessionId: s3.id, granted: true });
    await until(async () => (await session(s3.id)).status === 'active');
    await api().post(`/api/v1/assist/sessions/${s3.id}/end`).set(auth(token)).expect(200);
    expect(((await start(reg.deviceId).expect(201)).body as AssistSession).consent).toBe('granted_earlier');
    await api().post(`${rooms}/check-out`).set(auth(token)).send({}).expect((r) => expect(r.status).toBeLessThan(300));
    await db('rooms').where({ id: roomId }).update({ occupied: false });
  });

  it('takes a screenshot of an empty room\'s TV, and of an occupied one only during a session the guest allowed', async () => {
    const reg = await enroll(hotel, 'assist-tv-shot-0001');
    expect((await screenshot(reg.deviceId)).body.error.message).toBe('The TV is offline, so it cannot be reached right now');
    const tv = await connectTv(reg);
    const shot = (await screenshot(reg.deviceId).expect(200)).body as AssistScreenshot;
    expect(shot).toMatchObject({ deviceId: reg.deviceId, width: 1280, height: 720, reach: 'full' });
    expect(Buffer.from(shot.image.replace('data:image/jpeg;base64,', ''), 'base64').equals(SCREEN_JPEG)).toBe(true);
    expect(tv.screenshots).toEqual([{ staffName: ADMIN.fullName }]);

    // What the TV cannot do comes back as its own words.
    screenshotAnswer = { ok: false, error: 'Another app is in front' };
    expect((await screenshot(reg.deviceId)).body.error.message).toBe('Another app is in front');
    screenshotAnswer = { ok: true, image: Buffer.alloc(0), width: 1280, height: 720 };
    expect((await screenshot(reg.deviceId)).body.error.message).toBe('The TV sent a screenshot that could not be used');
    // Older answers with raw bytes work too.
    screenshotAnswer = { ok: true, image: SCREEN_JPEG, width: 1280, height: 720, reach: 'full' };
    expect((await screenshot(reg.deviceId).expect(200)).body.reach).toBe('full');

    // A checked-in guest: refused until they allow a remote assistance session.
    const room = (await api().post(`/api/v1/hotels/${hotel.id}/rooms`).set(auth(token)).send({ number: '410' }).expect(201)).body.id as string;
    await api().patch(`/api/v1/devices/${reg.deviceId}`).set(auth(token)).send({ roomId: room }).expect(200);
    await db('rooms').where({ id: room }).update({ occupied: true });
    const refused = await screenshot(reg.deviceId);
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toMatch(/^A guest is checked in to room 410/);
    const s = (await start(reg.deviceId).expect(201)).body as AssistSession;
    expect((await screenshot(reg.deviceId)).status).toBe(409);
    tv.socket.emit('assistConsent', { sessionId: s.id, granted: true });
    await until(async () => (await session(s.id)).status === 'active');
    expect((await screenshot(reg.deviceId)).status).toBe(200);
    await api().post(`/api/v1/assist/sessions/${s.id}/end`).set(auth(token)).expect(200);
    // The guest allowed help during this stay, so screenshots keep working until a new guest checks in.
    expect((await screenshot(reg.deviceId)).status).toBe(200);
    await api().post(`/api/v1/hotels/${hotel.id}/rooms/${room}/check-in`).set(auth(token)).send({ guestName: 'New Guest' }).expect((r) => expect(r.status).toBeLessThan(300));
    expect((await screenshot(reg.deviceId)).status).toBe(409);
    expect(tv.screenshots).toHaveLength(6);

    const audit = (await api().get('/api/v1/audit-logs?pageSize=200').set(auth(token)).expect(200)).body as { data: { action: string }[] };
    expect(audit.data.filter((a) => a.action === 'assist.screenshot')).toHaveLength(4);
  });

  it('keeps sessions to staff with remote assistance and their hotels', async () => {
    const reg = await enroll(otherHotel, 'assist-tv-other-001');
    const tv = await connectTv(reg);
    const roles = (await api().get('/api/v1/roles').set(auth(token))).body.data as { id: string; key: string }[];
    const role = (key: string) => roles.find((r) => r.key === key)!.id;
    await api().post('/api/v1/users').set(auth(token))
      .send({ email: 'assist-tech@hotel.test', fullName: 'Tech A', password: 'Strong-Password-9', roleIds: [role('technician')], mustChangePassword: false, allHotels: false, hotelIds: [hotel.id] })
      .expect(201);
    await api().post('/api/v1/users').set(auth(token))
      .send({ email: 'assist-desk@hotel.test', fullName: 'Desk', password: 'Strong-Password-9', roleIds: [role('front_desk')], mustChangePassword: false, allHotels: true, hotelIds: [] })
      .expect(201);
    const tech = (await login(app, 'assist-tech@hotel.test', 'Strong-Password-9')).accessToken;
    const desk = (await login(app, 'assist-desk@hotel.test', 'Strong-Password-9')).accessToken;
    expect((await start(reg.deviceId, desk)).status).toBe(403);
    expect((await start(reg.deviceId, tech)).status).toBe(404);
    expect((await screenshot(reg.deviceId, desk)).status).toBe(403);
    expect((await screenshot(reg.deviceId, tech)).status).toBe(404);

    const s = (await start(reg.deviceId).expect(201)).body as AssistSession;
    expect((await api().get(`/api/v1/assist/sessions/${s.id}`).set(auth(tech))).status).toBe(404);
    const techSocket = await connectAdmin(tech);
    expect(await techSocket.emitWithAck('assist:join', { sessionId: s.id })).toEqual({ ok: false, error: 'Assistance session not found' });
    const deskSocket = await connectAdmin(desk);
    expect(await deskSocket.emitWithAck('assist:join', { sessionId: s.id })).toEqual({ ok: false, error: 'Missing permission: remote.assist' });
    // Someone else's open session on the TV blocks a second one.
    const otherTech = await api().post('/api/v1/users').set(auth(token))
      .send({ email: 'assist-tech2@hotel.test', fullName: 'Tech B', password: 'Strong-Password-9', roleIds: [role('technician')], mustChangePassword: false, allHotels: true, hotelIds: [] });
    expect(otherTech.status).toBe(201);
    const tech2 = (await login(app, 'assist-tech2@hotel.test', 'Strong-Password-9')).accessToken;
    const busy = await start(reg.deviceId, tech2);
    expect(busy.status).toBe(409);
    expect(busy.body.error.message).toBe(`${ADMIN.fullName} is already helping on this TV`);

    tv.socket.emit('assistEnded', { sessionId: s.id });
    await until(async () => (await session(s.id)).status === 'ended');
    expect((await session(s.id)).endReason).toBe('ended_on_tv');

    const audit = (await api().get('/api/v1/audit-logs?pageSize=200').set(auth(token)).expect(200)).body as { data: { action: string }[] };
    expect(audit.data.map((a) => a.action)).toEqual(expect.arrayContaining(['assist.start', 'assist.end', 'assist.logs', 'assist.consent_granted', 'assist.consent_declined']));
  });
});
