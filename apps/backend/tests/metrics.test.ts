import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DeviceRegistrationResponse, Hotel } from '@hle/shared';
import { env } from '../src/config/env.js';
import { appVersion } from '../src/config/version.js';
import { deviceService } from '../src/services/device.service.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

const TOKEN = 'metrics-token-0123456789abcdef0123456789abcdef';
let app: Express;
let admin: string;
let tvs: DeviceRegistrationResponse[];

const api = () => request(app);
const scrape = () => api().get('/api/v1/metrics').set(auth(TOKEN));

/** The value of one series in Prometheus text output, e.g. value(text, 'hle_tvs{status="online"}'). */
function value(text: string, series: string): number | undefined {
  const line = text.split('\n').find((l) => l.startsWith(`${series} `));
  return line === undefined ? undefined : Number(line.slice(series.length + 1));
}

beforeAll(async () => {
  app = await setupApp();
  env.METRICS_TOKEN = TOKEN;
  admin = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  const hotel = (await api().post('/api/v1/hotels').set(auth(admin)).send({ code: 'METRICS', name: 'Metrics Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  const code = (await api().post(`/api/v1/hotels/${hotel.id}/enrollment-codes`).set(auth(admin)).send({ maxUses: 3 }).expect(201)).body.code as string;
  tvs = [];
  for (const hw of ['metrics-tv-0001', 'metrics-tv-0002', 'metrics-tv-0003']) {
    tvs.push((await api().post('/api/v1/devices/register').send({ enrollmentCode: code, hardwareId: hw }).expect(201)).body as DeviceRegistrationResponse);
  }
  for (const tv of tvs.slice(0, 2)) await deviceService.heartbeat(tv.deviceId, { metrics: {} }, null);
  await deviceService.flushPublished();
});

afterAll(() => {
  env.METRICS_TOKEN = undefined;
  vi.restoreAllMocks();
});

describe('GET /metrics', () => {
  it('needs the metrics token: no token, a wrong one or a staff token get 401', async () => {
    for (const headers of [{}, auth('wrong-token-0123456789abcdef0123456789abcd'), auth(admin)]) {
      const res = await api().get('/api/v1/metrics').set(headers).expect(401);
      expect(res.body.error.code).toBe('METRICS_TOKEN_REQUIRED');
    }
  });

  it('is off without METRICS_TOKEN, and says how to turn it on', async () => {
    env.METRICS_TOKEN = undefined;
    try {
      const res = await scrape().expect(401);
      expect(res.body.error.message).toMatch(/set METRICS_TOKEN/);
    } finally {
      env.METRICS_TOKEN = TOKEN;
    }
  });

  it('reports the fleet, the release and the process in the Prometheus format', async () => {
    const res = await scrape().expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/plain; version=0\.0\.4/);
    const text = res.text;
    expect(value(text, 'hle_tvs{status="online"}')).toBe(2);
    expect(value(text, 'hle_tvs{status="offline"}')).toBe(1);
    expect(value(text, 'hle_database_up')).toBe(1);
    expect(value(text, `hle_build_info{version="${appVersion}",revision="unknown"}`)).toBe(1);
    expect(value(text, 'hle_jobs{status="failed"}')).toBe(0);
    expect(value(text, 'hle_backup_last_timestamp_seconds')).toBe(0);
    expect(value(text, 'hle_realtime_connections{client="tv"}')).toBe(0);
    expect(text).toMatch(/^hle_process_resident_memory_bytes \d+/m);
  });

  it('counts requests by route pattern, so ids do not make new series', async () => {
    const hotels = (await api().get('/api/v1/hotels').set(auth(admin)).expect(200)).body.data as Hotel[];
    for (const h of hotels) await api().get(`/api/v1/hotels/${h.id}`).set(auth(admin)).expect(200);
    await api().get('/api/v1/no-such-route').set(auth(admin)).expect(404);
    await api().get(`/api/v1/hotels/${tvs[0]!.deviceId}`).set(auth(admin)).expect(404);

    const text = (await scrape().expect(200)).text;
    expect(value(text, 'hle_http_requests_total{method="GET",route="/api/v1/hotels/:hotelId",status="200"}')).toBe(hotels.length);
    expect(value(text, 'hle_http_requests_total{method="GET",route="/api/v1/hotels/:hotelId",status="404"}')).toBe(1);
    expect(value(text, 'hle_http_requests_total{method="GET",route="unmatched",status="404"}')).toBeGreaterThanOrEqual(1);
    expect(text).not.toContain(hotels[0]!.id);
    expect(value(text, 'hle_http_request_duration_seconds_count{method="GET",route="/api/v1/hotels/:hotelId"}')).toBe(hotels.length + 1);
  });

  it('still answers when the database does not, and says so', async () => {
    const repoSpy = vi.spyOn((await import('../src/repositories/device.repository.js')).DeviceRepository.prototype, 'statusCountsByHotel').mockRejectedValueOnce(new Error('connection refused'));
    const text = (await scrape().expect(200)).text;
    expect(value(text, 'hle_database_up')).toBe(0);
    repoSpy.mockRestore();
    expect(value((await scrape().expect(200)).text, 'hle_database_up')).toBe(1);
  });
});
