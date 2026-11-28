import { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { csvCell } from '../src/controllers/audit.controller.js';
import { createSocketServer } from '../src/socket/index.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
});

describe('audit log', () => {
  it('records logins, failures and admin actions with request metadata', async () => {
    await request(app).post('/api/v1/auth/login').set('User-Agent', 'vitest-agent').send({ email: ADMIN.email, password: 'Nope-nope-123' });
    const res = await request(app).get('/api/v1/audit-logs').query({ action: 'auth.login', outcome: 'failure' }).set(auth(token));
    expect(res.status).toBe(200);
    const entry = res.body.data[0];
    expect(entry.actorEmail).toBe(ADMIN.email);
    expect(entry.userAgent).toBe('vitest-agent');
    expect(entry.metadata.reason).toBe('bad_password');
    expect(entry.requestId).toBeTruthy();
    const bootstrap = await request(app).get('/api/v1/audit-logs').query({ action: 'user.create' }).set(auth(token));
    expect(bootstrap.body.data.some((e: { metadata: { source?: string } }) => e.metadata?.source === 'bootstrap')).toBe(true);
  });

  it('filters by date range, sorts and lists distinct actions', async () => {
    const future = await request(app).get('/api/v1/audit-logs').query({ from: new Date(Date.now() + 3600_000).toISOString() }).set(auth(token));
    expect(future.body.meta.total).toBe(0);
    const asc = await request(app).get('/api/v1/audit-logs').query({ sort: 'occurredAt', order: 'asc', pageSize: 50 }).set(auth(token));
    const times = asc.body.data.map((e: { occurredAt: string }) => e.occurredAt);
    expect([...times].sort()).toEqual(times);
    const actions = await request(app).get('/api/v1/audit-logs/actions').set(auth(token));
    expect(actions.body.data).toContain('auth.login');
  });

  it('exports CSV and JSON and audits the export', async () => {
    const csv = await request(app).get('/api/v1/audit-logs/export').query({ format: 'csv' }).set(auth(token));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text.split('\n')[0]).toBe('occurredAt,actorEmail,actorId,action,outcome,entityType,entityId,ipAddress,userAgent,requestId,metadata');
    const json = await request(app).get('/api/v1/audit-logs/export').query({ format: 'json' }).set(auth(token));
    expect(Array.isArray(JSON.parse(json.text))).toBe(true);
    const exported = await request(app).get('/api/v1/audit-logs').query({ action: 'audit.export' }).set(auth(token));
    expect(exported.body.meta.total).toBeGreaterThanOrEqual(2);
  });

  it('neutralises spreadsheet formulas in CSV cells', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell(null)).toBe('');
  });
});

describe('realtime', () => {
  const httpServer = createServer();
  let url = '';
  let close: () => Promise<void>;

  beforeAll(async () => {
    httpServer.on('request', app);
    close = createSocketServer(httpServer).close;
    await new Promise<void>((r) => httpServer.listen(0, r));
    url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await close();
  });

  it('rejects unauthenticated sockets', async () => {
    const socket = ioClient(`${url}/admin`, { transports: ['websocket'], auth: {} });
    const err = await new Promise<Error & { data?: { code: string } }>((resolve) => socket.on('connect_error', resolve));
    expect(err.data?.code).toBe('UNAUTHORIZED');
    socket.close();
  });

  it('streams new audit entries and disconnects revoked sessions', async () => {
    const s = await login(app, ADMIN.email, ADMIN.password);
    const socket = ioClient(`${url}/admin`, { transports: ['websocket'], auth: { token: s.accessToken } });
    await new Promise<void>((r) => socket.on('connect', () => r()));
    const ack = await socket.emitWithAck('subscribe:audit');
    expect(ack.ok).toBe(true);

    const received = new Promise<{ action: string }>((resolve) => socket.on('audit:created', resolve));
    await request(app).post('/api/v1/roles').set(auth(s.accessToken)).send({ key: 'rt_role', name: 'Realtime', permissions: [] });
    expect((await received).action).toBe('role.create');

    const revoked = new Promise<{ reason: string }>((resolve) => socket.on('session:revoked', resolve));
    const disconnected = new Promise<void>((resolve) => socket.on('disconnect', () => resolve()));
    await request(app).post('/api/v1/auth/logout-all').set(auth(s.accessToken));
    expect((await revoked).reason).toBe('logout_all');
    await disconnected;
    socket.close();
  });
});
