import { existsSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import sharp from 'sharp';
import { io as ioClient, type Socket } from 'socket.io-client';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DeviceConfig, DeviceRegistrationResponse, Hotel, RoomImportResult } from '@hle/shared';
import { createSocketServer } from '../src/socket/index.js';
import { parseCsv } from '../src/utils/csv.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
const httpServer = createServer();
let url = '';
let closeSockets: () => Promise<void>;
const sockets: Socket[] = [];

const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 4, background: { r: 37, g: 125, b: 224, alpha: 1 } } }).png().toBuffer();

const importRooms = (csv: string, fields: Record<string, string> = {}) => {
  const req = request(app).post(`/api/v1/hotels/${hotel.id}/rooms/import`).set(auth(token));
  for (const [k, v] of Object.entries(fields)) req.field(k, v);
  return req.attach('file', Buffer.from(csv, 'utf8'), { filename: 'rooms.csv', contentType: 'text/csv' });
};

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  httpServer.on('request', app);
  closeSockets = createSocketServer(httpServer).close;
  await new Promise<void>((r) => httpServer.listen(0, r));
  url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  const res = await request(app).post('/api/v1/hotels').set(auth(token)).send({ code: 'SEA-01', name: 'Sea Breeze', timezone: 'Europe/Tirane' });
  expect(res.status).toBe(201);
  hotel = res.body as Hotel;
});

afterAll(async () => {
  sockets.forEach((s) => s.close());
  await closeSockets();
});

describe('csv parser', () => {
  it('handles quotes, embedded delimiters and line breaks, CRLF, BOM and semicolons', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n"multi\nline",z\n').map((r) => [r.line, r.cells])).toEqual([
      [1, ['a', 'b']],
      [2, ['x, y', 'say "hi"']],
      [4, ['multi\nline', 'z']],
    ]);
    expect(parseCsv('number;floor\n101;1').map((r) => r.cells)).toEqual([['number', 'floor'], ['101', '1']]);
    expect(() => parseCsv('a\n"open')).toThrow(/Unterminated/);
  });
});

describe('guest experience settings', () => {
  it('starts with sensible defaults', () => {
    expect(hotel).toMatchObject({ guestLanguages: ['en'], welcomeMessages: {}, checkInTime: '14:00', checkOutTime: '12:00', logoUrl: null, accentColor: '#2563EB' });
  });

  it('updates languages, messages, times and Wi-Fi; keeps the default language offered', async () => {
    const res = await request(app)
      .patch(`/api/v1/hotels/${hotel.id}`)
      .set(auth(token))
      .send({
        defaultLanguage: 'sq',
        guestLanguages: ['en', 'it'],
        welcomeMessages: { sq: 'Mirë se vini', en: 'Welcome', it: '  ' },
        checkInTime: '15:00',
        checkOutTime: '11:00',
        wifiSsid: 'SeaBreeze-Guest',
        wifiPassword: 'sunny-days-42',
        accentColor: '#0aac23',
      });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      defaultLanguage: 'sq',
      guestLanguages: ['sq', 'en', 'it'],
      welcomeMessages: { sq: 'Mirë se vini', en: 'Welcome' },
      checkInTime: '15:00',
      wifiSsid: 'SeaBreeze-Guest',
      accentColor: '#0AAC23',
    });

    const audit = await request(app).get('/api/v1/audit-logs').query({ action: 'hotel.update', entityId: hotel.id }).set(auth(token));
    const changes = (audit.body.data[0] as { metadata: { changes: Record<string, { to: unknown }> } }).metadata.changes;
    expect(changes.wifiPassword!.to).toBe('(hidden)');
  });

  it('validates the new fields', async () => {
    const bad = await request(app)
      .patch(`/api/v1/hotels/${hotel.id}`)
      .set(auth(token))
      .send({ checkInTime: '25:00', accentColor: 'blue', guestLanguages: ['english'], wifiPassword: 'x'.repeat(64) });
    expect(bad.status).toBe(422);
    const paths = (bad.body.error.details as { path: string }[]).map((d) => d.path).sort();
    expect(paths).toEqual(['accentColor', 'checkInTime', 'guestLanguages.0', 'wifiPassword']);

    const stray = await request(app).patch(`/api/v1/hotels/${hotel.id}`).set(auth(token)).send({ welcomeMessages: { de: 'Willkommen' } });
    expect(stray.status).toBe(422);
    expect(stray.body.error.details[0].path).toBe('welcomeMessages');
  });
});

describe('hotel logo', () => {
  it('normalises, stores and serves an uploaded logo, then removes it', async () => {
    const res = await request(app).post(`/api/v1/hotels/${hotel.id}/logo`).set(auth(token)).attach('logo', await png(3000, 1000), { filename: 'logo.png', contentType: 'image/png' });
    expect(res.status).toBe(200);
    const logoUrl = (res.body as Hotel).logoUrl!;
    expect(logoUrl).toMatch(new RegExp(`^/media/hotels/${hotel.id}/logo-[0-9a-f]{16}\\.png$`));

    const served = await request(app).get(logoUrl).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(served.status).toBe(200);
    expect(served.headers['cache-control']).toContain('immutable');
    const meta = await sharp(served.body as Buffer).metadata();
    expect([meta.width, meta.height]).toEqual([1200, 400]);

    const file = path.join(process.env.MEDIA_DIR!, logoUrl.replace('/media/', ''));
    expect(existsSync(file)).toBe(true);
    const removed = await request(app).delete(`/api/v1/hotels/${hotel.id}/logo`).set(auth(token));
    expect(removed.body.logoUrl).toBeNull();
    expect(existsSync(file)).toBe(false);
    expect((await request(app).get(logoUrl)).status).toBe(404);
  });

  it('rejects files that are not images', async () => {
    const fake = await request(app).post(`/api/v1/hotels/${hotel.id}/logo`).set(auth(token)).attach('logo', Buffer.from('<svg/>'), { filename: 'x.png', contentType: 'image/png' });
    expect(fake.status).toBe(422);
    const svg = await request(app).post(`/api/v1/hotels/${hotel.id}/logo`).set(auth(token)).attach('logo', Buffer.from('<svg/>'), { filename: 'x.svg', contentType: 'image/svg+xml' });
    expect(svg.status).toBe(415);
    const none = await request(app).post(`/api/v1/hotels/${hotel.id}/logo`).set(auth(token));
    expect(none.status).toBe(422);
  });
});

describe('room import and export', () => {
  it('reports every problem and writes nothing when the file has errors', async () => {
    const res = await importRooms('Room Number,Floor,Status,Occupied\n101,1,available,no\n102,1,broken,maybe\n101,1,,\n,2,,\n');
    expect(res.status).toBe(422);
    const body = res.body as RoomImportResult;
    expect(body.applied).toBe(false);
    expect(body.errors).toEqual([
      { line: 3, message: expect.stringContaining('Unknown status "broken"') },
      { line: 3, message: expect.stringContaining('Occupied must be yes or no') },
      { line: 4, message: 'Room 101 is also on line 2' },
      { line: 5, message: 'Room number is empty' },
    ]);
    const rooms = await request(app).get(`/api/v1/hotels/${hotel.id}/rooms`).set(auth(token));
    expect(rooms.body.meta.total).toBe(0);
  });

  it('requires a room number column', async () => {
    const res = await importRooms('floor,type\n1,double\n');
    expect(res.status).toBe(422);
    expect(res.body.errors[0].message).toMatch(/Missing a "number" column/);
  });

  it('previews with a dry run, then creates and updates rooms', async () => {
    const csv = 'number,floor,room_type,status,occupied,notes\n101,1,Double,available,no,\n102,1,Suite,out of order,yes,Leak\n-1A,-1,Staff,,,\n';
    const preview = await importRooms(csv, { dryRun: 'true' });
    expect(preview.body).toMatchObject({ dryRun: true, applied: false, rows: 3, created: 3, updated: 0 });
    expect((await request(app).get(`/api/v1/hotels/${hotel.id}/rooms`).set(auth(token))).body.meta.total).toBe(0);

    const applied = await importRooms(csv);
    expect(applied.status).toBe(200);
    expect(applied.body).toMatchObject({ applied: true, created: 3, updated: 0, unchanged: 0, errors: [] });

    const again = await importRooms('number,status\n101,maintenance\n102,out_of_order\n');
    expect(again.body).toMatchObject({ applied: true, created: 0, updated: 1, unchanged: 1 });
    const room101 = (await request(app).get(`/api/v1/hotels/${hotel.id}/rooms`).query({ search: '101' }).set(auth(token))).body.data[0];
    expect(room101).toMatchObject({ number: '101', floor: '1', roomType: 'Double', status: 'maintenance' });

    const createOnly = await importRooms('number\n101\n103\n', { mode: 'create' });
    expect(createOnly.status).toBe(422);
    expect(createOnly.body.errors).toEqual([{ line: 2, message: 'Room 101 already exists' }]);
  });

  it('exports rooms as CSV that imports back unchanged', async () => {
    const res = await request(app).get(`/api/v1/hotels/${hotel.id}/rooms/export`).set(auth(token));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const text = res.text;
    expect(text.split('\r\n')[0]).toBe('﻿number,floor,room_type,status,occupied,notes');
    expect(text).toContain(`"'-1A","'-1"`);
    const roundTrip = await importRooms(text);
    expect(roundTrip.body).toMatchObject({ applied: true, created: 0, updated: 0, unchanged: 3 });
  });
});

describe('TV configuration', () => {
  let reg: DeviceRegistrationResponse;

  beforeAll(async () => {
    const code = (await request(app).post(`/api/v1/hotels/${hotel.id}/enrollment-codes`).set(auth(token)).send({})).body.code as string;
    reg = (await request(app).post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId: 'cfg-tv-0001' })).body as DeviceRegistrationResponse;
  });

  it('serves the guest home screen config to the TV with its credentials only', async () => {
    expect((await request(app).get('/api/v1/device/config')).status).toBe(401);
    expect((await request(app).get('/api/v1/device/config').set('Authorization', `Device ${reg.deviceId}:wrong`)).status).toBe(401);
    expect((await request(app).get('/api/v1/device/config').set(auth(token))).status).toBe(401);

    const res = await request(app).get('/api/v1/device/config').set('Authorization', `Device ${reg.deviceId}:${reg.deviceSecret}`);
    expect(res.status).toBe(200);
    const config = res.body as DeviceConfig;
    expect(config.hotel).toMatchObject({ name: 'Sea Breeze', defaultLanguage: 'sq', wifiSsid: 'SeaBreeze-Guest', wifiPassword: 'sunny-days-42', checkInTime: '15:00' });
    expect(config.room).toBeNull();
  });

  it('tells connected TVs to reload when their hotel or assignment changes', async () => {
    const tv = ioClient(`${url}/device`, { transports: ['websocket'], auth: { deviceId: reg.deviceId, secret: reg.deviceSecret }, reconnection: false });
    sockets.push(tv);
    await new Promise((resolve) => tv.on('registered', resolve));

    let changed = new Promise((resolve) => tv.once('configChanged', resolve));
    await request(app).patch(`/api/v1/hotels/${hotel.id}`).set(auth(token)).send({ wifiPassword: 'new-pass-2027' }).expect(200);
    await changed;

    const room = (await request(app).get(`/api/v1/hotels/${hotel.id}/rooms`).query({ search: '102' }).set(auth(token))).body.data[0] as { id: string };
    changed = new Promise((resolve) => tv.once('configChanged', resolve));
    await request(app).patch(`/api/v1/devices/${reg.deviceId}`).set(auth(token)).send({ roomId: room.id }).expect(200);
    await changed;

    const config = (await request(app).get('/api/v1/device/config').set('Authorization', `Device ${reg.deviceId}:${reg.deviceSecret}`)).body as DeviceConfig;
    expect(config.room).toMatchObject({ number: '102', floor: '1' });
    expect(config.hotel!.wifiPassword).toBe('new-pass-2027');
  });
});
