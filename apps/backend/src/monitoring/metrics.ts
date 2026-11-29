import { createHash, timingSafeEqual } from 'node:crypto';
import type { Application, Request, RequestHandler } from 'express';
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from '@prometheus-io/client';
import { env } from '../config/env.js';
import { appRevision, appVersion } from '../config/version.js';
import { logger } from '../config/logger.js';
import { db } from '../database/knex.js';
import { realtimeStats } from '../realtime/stats.js';
import { AlertRepository } from '../repositories/alert.repository.js';
import { DeviceRepository } from '../repositories/device.repository.js';
import { backupService } from '../services/backup.service.js';
import { ALL_HOTELS } from '../services/hotel-scope.js';
import { jobQueue } from '../services/job-queue.service.js';
import { Errors } from '../utils/errors.js';
import { routeMatcher } from './routes.js';

/**
 * Prometheus metrics for this server: requests, the process, and the state of the fleet, the
 * background queue and backups, read when Prometheus scrapes GET /api/v1/metrics.
 */
export const registry = new Registry();
collectDefaultMetrics({ register: registry, prefix: 'hle_' });

const DEVICE_STATUSES = ['online', 'warning', 'offline'] as const;

const httpRequests = new Counter({
  name: 'hle_http_requests_total',
  help: 'HTTP requests answered, by route pattern and status code',
  labelNames: ['method', 'route', 'status'] as const,
  registers: [registry],
});
const httpDuration = new Histogram({
  name: 'hle_http_request_duration_seconds',
  help: 'Time to answer HTTP requests, by route pattern',
  labelNames: ['method', 'route'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

new Gauge({
  name: 'hle_build_info',
  help: 'The running release; always 1',
  labelNames: ['version', 'revision'] as const,
  registers: [registry],
  collect() {
    this.set({ version: appVersion, revision: appRevision ?? 'unknown' }, 1);
  },
});

new Gauge({
  name: 'hle_realtime_connections',
  help: 'Open Socket.IO connections to this server, TVs counted once however many sockets they hold',
  labelNames: ['client'] as const,
  registers: [registry],
  collect() {
    const s = realtimeStats.snapshot();
    this.set({ client: 'tv' }, s.deviceClients);
    this.set({ client: 'admin' }, s.adminClients);
  },
});

const databaseUp = new Gauge({ name: 'hle_database_up', help: '1 when the database answered during this scrape', registers: [registry] });
const tvs = new Gauge({ name: 'hle_tvs', help: 'Enrolled TVs by status', labelNames: ['status'] as const, registers: [registry] });
const alerts = new Gauge({ name: 'hle_alerts_active', help: 'Open and acknowledged alerts', labelNames: ['severity'] as const, registers: [registry] });
const jobs = new Gauge({ name: 'hle_jobs', help: 'Background jobs by status (failed: gave up and not retried)', labelNames: ['status'] as const, registers: [registry] });
const jobsBehind = new Gauge({ name: 'hle_jobs_oldest_waiting_seconds', help: 'How long the oldest due job has waited; 0 when none is waiting', registers: [registry] });
const lastBackup = new Gauge({ name: 'hle_backup_last_timestamp_seconds', help: 'When the newest database backup was made (Unix time); 0 when there is none', registers: [registry] });
const backupCount = new Gauge({ name: 'hle_backups', help: 'Database backups kept on the server', registers: [registry] });

const devices = new DeviceRepository();
const alertRepo = new AlertRepository();

/** Reads the state that lives in the database. A database outage is reported, not thrown, so Prometheus still gets the rest. */
async function collectState(): Promise<void> {
  try {
    const [byHotel, active, queue, backups] = await Promise.all([devices.statusCountsByHotel(), alertRepo.countActive(ALL_HOTELS), jobQueue.summary(), backupService.summary()]);
    databaseUp.set(1);
    for (const status of DEVICE_STATUSES) tvs.set({ status }, byHotel.filter((r) => r.status === status).reduce((n, r) => n + r.n, 0));
    alerts.set({ severity: 'critical' }, active.critical);
    alerts.set({ severity: 'other' }, active.open - active.critical);
    jobs.set({ status: 'queued' }, queue.queued);
    jobs.set({ status: 'running' }, queue.running);
    jobs.set({ status: 'failed' }, queue.failed);
    jobsBehind.set(queue.oldestWaitingSeconds ?? 0);
    lastBackup.set(backups.lastAt ? Math.floor(Date.parse(backups.lastAt) / 1000) : 0);
    backupCount.set(backups.count);
  } catch (err) {
    logger.warn({ err }, 'Metrics: the database did not answer');
    databaseUp.set(0);
  }
}

const matchers = new WeakMap<Application, ReturnType<typeof routeMatcher>>();

/**
 * The route pattern (/api/v1/hotels/:hotelId), never the raw path, so ids and probes do not create
 * new series. Matched against the app's routes, so failed requests are labelled the same way.
 */
function routeLabel(req: Request): string {
  const path = req.originalUrl.split('?')[0]!;
  if (path.startsWith('/media/')) return '/media';
  let match = matchers.get(req.app);
  if (!match) {
    match = routeMatcher(req.app);
    matchers.set(req.app, match);
  }
  return match(req.method, path) ?? 'unmatched';
}

/** Counts and times every request once its response is sent. */
export const httpMetrics: RequestHandler = (req, res, next) => {
  const end = httpDuration.startTimer();
  res.on('finish', () => {
    const route = routeLabel(req);
    httpRequests.inc({ method: req.method, route, status: String(res.statusCode) });
    end({ method: req.method, route });
  });
  next();
};

const digest = (value: string) => createHash('sha256').update(value).digest();

/** True when the Authorization header carries METRICS_TOKEN. Without METRICS_TOKEN set, metrics are off. */
function authorized(header: string | undefined): boolean {
  if (!env.METRICS_TOKEN || !header?.startsWith('Bearer ')) return false;
  return timingSafeEqual(digest(header.slice('Bearer '.length).trim()), digest(env.METRICS_TOKEN));
}

/** GET /api/v1/metrics, in the Prometheus text format. */
export const metricsEndpoint: RequestHandler = async (req, res) => {
  if (!authorized(req.header('authorization'))) {
    throw Errors.unauthorized(env.METRICS_TOKEN ? 'A valid metrics token is required' : 'Metrics are turned off; set METRICS_TOKEN to turn them on', 'METRICS_TOKEN_REQUIRED');
  }
  await collectState();
  res.setHeader('Content-Type', registry.contentType);
  res.send(await registry.metrics());
};
