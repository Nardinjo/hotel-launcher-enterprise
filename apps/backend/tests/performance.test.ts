import request from 'supertest';
import type { Express, Request } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BackgroundJob, Device, DeviceConfig, DeviceRegistrationResponse, Hotel, MediaAsset, Paginated, SystemInfo } from '@hle/shared';
import sharp from 'sharp';
import { db } from '../src/database/knex.js';
import { pruneImageVariants } from '../src/middleware/image-variants.js';
import { MEDIA_ROOT } from '../src/services/media.service.js';
import { scheduleMaintenance, defineMaintenanceJobs } from '../src/jobs/maintenance.job.js';
import { callerKey } from '../src/middleware/rate-limit.js';
import { eventBus } from '../src/realtime/event-bus.js';
import { deviceService } from '../src/services/device.service.js';
import { jobQueue } from '../src/services/job-queue.service.js';
import { jsonEtag } from '../src/utils/http-cache.js';
import { TtlCache } from '../src/utils/ttl-cache.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotel: Hotel;
const tvs: DeviceRegistrationResponse[] = [];
const api = () => request(app);
const tvAuth = (tv: DeviceRegistrationResponse) => ({ Authorization: `Device ${tv.deviceId}:${tv.deviceSecret}` });

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotel = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'PERF', name: 'Harbour View', timezone: 'UTC' }).expect(201)).body as Hotel;
  const code = (await api().post(`/api/v1/hotels/${hotel.id}/enrollment-codes`).set(auth(token)).send({}).expect(201)).body.code as string;
  for (const id of ['perf-tv-0001', 'perf-tv-0002', 'perf-tv-0003']) {
    tvs.push((await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId: id }).expect(201)).body as DeviceRegistrationResponse);
  }
  await deviceService.flushPublished();
});

describe('TV settings caching', () => {
  it('answers 304 to a TV that has the current settings, and new settings after a change', async () => {
    const first = await api().get('/api/v1/device/config').set(tvAuth(tvs[0]!)).expect(200);
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^"[\w-]{27}"$/);
    expect(first.headers['cache-control']).toBe('private, no-cache');
    // generatedAt changes on every answer; the ETag does not.
    const again = await api().get('/api/v1/device/config').set(tvAuth(tvs[0]!)).expect(200);
    expect(again.headers.etag).toBe(etag);
    await api().get('/api/v1/device/config').set(tvAuth(tvs[0]!)).set('If-None-Match', etag).expect(304);
    // Another TV with a different room or name has its own settings.
    const other = await api().get('/api/v1/device/config').set(tvAuth(tvs[1]!)).expect(200);
    expect(other.headers.etag).not.toBe(etag);

    // The hotel part is cached, and dropped when the hotel changes.
    await api().patch(`/api/v1/hotels/${hotel.id}`).set(auth(token)).send({ name: 'Harbour View Grand', wifiSsid: 'HV-Guest', wifiPassword: 'Sea-Breeze-2026' }).expect(200);
    const changed = await api().get('/api/v1/device/config').set(tvAuth(tvs[0]!)).set('If-None-Match', etag).expect(200);
    const config = changed.body as DeviceConfig;
    expect(config.hotel).toMatchObject({ name: 'Harbour View Grand', wifiSsid: 'HV-Guest', wifiPassword: 'Sea-Breeze-2026' });
    expect(changed.headers.etag).not.toBe(etag);
  });

  it('revalidates the channel list and the programme guide too', async () => {
    const channels = await api().get('/api/v1/device/channels').set(tvAuth(tvs[0]!)).expect(200);
    await api().get('/api/v1/device/channels').set(tvAuth(tvs[0]!)).set('If-None-Match', channels.headers.etag as string).expect(304);
    const guide = await api().get('/api/v1/device/epg').set(tvAuth(tvs[0]!)).expect(200);
    // The window moves with the clock, the programmes in it decide the ETag.
    await api().get('/api/v1/device/epg').set(tvAuth(tvs[0]!)).set('If-None-Match', `W/${guide.headers.etag as string}`).expect(304);
  });

  it('computes ETags from content, leaving out the fields named', () => {
    expect(jsonEtag({ a: 1, at: 'x' }, ['at'])).toBe(jsonEtag({ a: 1, at: 'y' }, ['at']));
    expect(jsonEtag({ a: 1 })).not.toBe(jsonEtag({ a: 2 }));
  });

  it('loads a value once for concurrent requests and forgets failures', async () => {
    const cache = new TtlCache<string, number>(60_000);
    let loads = 0;
    const load = async () => {
      loads++;
      await new Promise((r) => setTimeout(r, 10));
      return 42;
    };
    expect(await Promise.all([cache.get('h', load), cache.get('h', load), cache.get('h', load)])).toEqual([42, 42, 42]);
    expect(loads).toBe(1);
    await expect(cache.get('bad', () => Promise.reject(new Error('down')))).rejects.toThrow('down');
    expect(await cache.get('bad', async () => 7)).toBe(7);
    cache.delete('h');
    await cache.get('h', load);
    expect(loads).toBe(2);
  });
});

describe('Image copies for the web admin', () => {
  it('serves smaller WebP copies at the allowed widths and removes them with their image', async () => {
    const big = await sharp({ create: { width: 1920, height: 1080, channels: 3, background: { r: 20, g: 90, b: 150 } } }).jpeg().toBuffer();
    const asset = (await api().post('/api/v1/media/assets').set(auth(token)).field('name', 'Lobby').attach('file', big, { filename: 'lobby.jpg', contentType: 'image/jpeg' }).expect(201)).body as MediaAsset;
    const full = await api().get(asset.url).buffer(true).expect(200);

    const small = await api().get(`${asset.url}?w=480`).set('Accept', 'image/avif,image/webp,*/*').buffer(true).expect(200);
    expect(small.headers['content-type']).toBe('image/webp');
    expect(small.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(small.headers.vary).toContain('Accept');
    expect((await sharp(small.body as Buffer).metadata()).width).toBe(480);
    expect((small.body as Buffer).length).toBeLessThan((full.body as Buffer).length / 4);
    // Made once, then served from disk.
    const again = await api().get(`${asset.url}?w=480`).set('Accept', 'image/webp').buffer(true).expect(200);
    expect(Buffer.compare(again.body as Buffer, small.body as Buffer)).toBe(0);

    const jpeg = await api().get(`${asset.url}?w=160`).set('Accept', 'image/jpeg').buffer(true).expect(200);
    expect(jpeg.headers['content-type']).toBe('image/jpeg');
    expect((await sharp(jpeg.body as Buffer).metadata()).width).toBe(160);
    // Other widths get the original; copies are not reachable directly.
    expect((await api().get(`${asset.url}?w=333`).buffer(true).expect(200)).body).toEqual(full.body);
    await api().get('/media/.variants/').expect(404);
    await api().get(`/media/..%2f..%2fpackage.json?w=160`).expect(404);

    expect(await pruneImageVariants(MEDIA_ROOT)).toBe(0);
    await api().delete(`/api/v1/media/assets/${asset.id}`).set(auth(token)).expect(204);
    expect(await pruneImageVariants(MEDIA_ROOT)).toBeGreaterThanOrEqual(2);
  });
});

describe('Live fleet updates', () => {
  it('sends heartbeats of many TVs as one batch', async () => {
    const batches: Device[][] = [];
    const off = eventBus.on('devices.updated', (d) => batches.push(d));
    try {
      for (const tv of tvs) await deviceService.heartbeat(tv.deviceId, { metrics: { cpuPercent: 12, temperatureC: 40 } }, null);
      await deviceService.heartbeat(tvs[0]!.deviceId, { metrics: { cpuPercent: 30, temperatureC: 41 } }, null);
      expect(batches).toHaveLength(0);
      await deviceService.flushPublished();
      expect(batches).toHaveLength(1);
      // Each TV once, with its latest state.
      expect(batches[0]!.map((d) => d.id).sort()).toEqual(tvs.map((t) => t.deviceId).sort());
      expect(batches[0]!.find((d) => d.id === tvs[0]!.deviceId)!.metrics?.cpuPercent).toBe(30);
    } finally {
      off();
    }
  });

  it('raises and clears health alerts from heartbeats', async () => {
    const tv = tvs[2]!;
    const alerts = async () => (await db('alerts').where({ device_id: tv.deviceId }).whereIn('status', ['open', 'acknowledged']).pluck('type')) as string[];
    await deviceService.heartbeat(tv.deviceId, { metrics: { temperatureC: 95 } }, null);
    expect(await alerts()).toEqual(['device_high_temperature']);
    await deviceService.heartbeat(tv.deviceId, { metrics: { temperatureC: 96 } }, null);
    expect(await alerts()).toEqual(['device_high_temperature']);
    await deviceService.heartbeat(tv.deviceId, { metrics: { temperatureC: 45 } }, null);
    expect(await alerts()).toEqual([]);
  });
});

describe('Rate limits', () => {
  it('counts signed-in callers by user or API key, others by address', () => {
    const req = (r: object) => ({ ip: '203.0.113.9', ...r }) as unknown as Request;
    expect(callerKey(req({ ctx: { apiKey: { id: 'k1' } }, auth: { user: { id: 'u1' } } }))).toBe('key:k1');
    expect(callerKey(req({ ctx: {}, auth: { user: { id: 'u1' } } }))).toBe('user:u1');
    expect(callerKey(req({ ctx: {} }))).toBe('ip:203.0.113.9');
  });
});

describe('Background jobs', () => {
  let failures = 0;
  const ran: string[] = [];

  beforeAll(() => {
    jobQueue.define<{ name: string }>('test.flaky', {
      maxAttempts: 2,
      retryDelayMs: () => 0,
      run: async ({ name }, ctx) => {
        ran.push(`${name}#${ctx.attempt}`);
        if (failures-- > 0) throw new Error(`Broke on try ${ctx.attempt}`);
      },
    });
  });
  afterAll(async () => {
    await db('background_jobs').where('type', 'test.flaky').delete();
  });

  it('retries a failing job, then keeps it as failed until someone runs it again', async () => {
    failures = 1;
    await jobQueue.enqueue('test.flaky', { name: 'a' });
    await jobQueue.drain();
    expect(ran).toEqual(['a#1', 'a#2']);

    failures = 5;
    await jobQueue.enqueue('test.flaky', { name: 'b' });
    await jobQueue.drain();
    const failed = (await api().get('/api/v1/system/jobs').query({ status: 'failed', type: 'test.flaky' }).set(auth(token)).expect(200)).body as Paginated<BackgroundJob>;
    expect(failed.data).toHaveLength(1);
    expect(failed.data[0]).toMatchObject({ status: 'failed', attempts: 2, maxAttempts: 2, lastError: 'Broke on try 2', label: 'test.flaky' });

    const info = (await api().get('/api/v1/system').set(auth(token)).expect(200)).body as SystemInfo;
    expect(info.jobs.failed).toBeGreaterThanOrEqual(1);
    expect(info.realtime).toMatchObject({ tvsConnected: expect.any(Number), adminClients: expect.any(Number) });

    failures = 0;
    const retried = (await api().post(`/api/v1/system/jobs/${failed.data[0]!.id}/retry`).set(auth(token)).expect(200)).body as BackgroundJob;
    expect(retried).toMatchObject({ status: 'queued', attempts: 0 });
    await jobQueue.drain();
    expect(ran.at(-1)).toBe('b#1');
    const done = (await api().get('/api/v1/system/jobs').query({ type: 'test.flaky' }).set(auth(token)).expect(200)).body as Paginated<BackgroundJob>;
    expect(done.data.every((j) => j.status === 'succeeded')).toBe(true);
    await api().post(`/api/v1/system/jobs/${failed.data[0]!.id}/retry`).set(auth(token)).expect(409);
    const audit = (await api().get('/api/v1/audit-logs').query({ action: 'job.retry' }).set(auth(token)).expect(200)).body as { data: { entityId: string }[] };
    expect(audit.data[0]!.entityId).toBe(failed.data[0]!.id);
  });

  it('queues maintenance once an hour across server instances, and runs it', async () => {
    defineMaintenanceJobs();
    const hour = new Date('2026-11-29T03:20:00Z');
    expect(await scheduleMaintenance(hour)).toBe(10);
    expect(await scheduleMaintenance(new Date('2026-11-29T03:59:00Z'))).toBe(0);
    await jobQueue.drain();
    const jobs = (await db('background_jobs').where('unique_key', 'like', '%:2026-11-29T03')) as { status: string; type: string }[];
    expect(jobs).toHaveLength(10);
    expect(jobs.every((j) => j.status === 'succeeded')).toBe(true);
    const types = (await api().get('/api/v1/system/jobs/types').set(auth(token)).expect(200)).body as string[];
    expect(types).toEqual(expect.arrayContaining(['backup.scheduled', 'cleanup.audit_log']));
  });

  it('only lets administrators who manage settings run jobs again', async () => {
    const viewer = (await db('roles').where({ key: 'viewer' }).first('id')) as { id: string } | undefined;
    expect(viewer).toBeTruthy();
    await api().post('/api/v1/users').set(auth(token)).send({ email: 'perf.viewer@hotel.test', fullName: 'Perf Viewer', password: 'Harbour-Lamp7', roleIds: [viewer!.id], allHotels: true, mustChangePassword: false }).expect(201);
    const viewerToken = (await login(app, 'perf.viewer@hotel.test', 'Harbour-Lamp7')).accessToken;
    await api().post('/api/v1/system/jobs/00000000-0000-4000-8000-000000000000/retry').set(auth(viewerToken)).expect(403);
  });
});
