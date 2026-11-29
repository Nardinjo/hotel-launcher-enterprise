import { appVersion } from '../config/version.js';
import os from 'node:os';
import type { BreakdownItem, DashboardSummary, FleetTrendPoint, SystemHealth } from '@hle/shared';
import { env } from '../config/env.js';
import { db } from '../database/knex.js';
import { AlertRepository } from '../repositories/alert.repository.js';
import { applyHotelScope, type HotelScope } from './hotel-scope.js';
import { toIsoRequired } from '../utils/time.js';

type Count = { n: number | string };
const num = (row: Count | undefined) => Number(row?.n ?? 0);

/** Read-only aggregates for the dashboard, always restricted to the caller's hotels. */
export class DashboardService {
  async summary(scope: HotelScope): Promise<DashboardSummary> {
    const hotels = (await applyHotelScope(db('hotels'), 'id', scope).groupBy('status').select('status').count({ n: '*' })) as ({ status: string } & Count)[];
    const rooms = (await applyHotelScope(db('rooms'), 'hotel_id', scope)
      .select(
        db.raw('COUNT(*) as total'),
        db.raw('SUM(CASE WHEN occupied THEN 1 ELSE 0 END) as occupied'),
        db.raw("SUM(CASE WHEN status <> 'available' THEN 1 ELSE 0 END) as out_of_service"),
      )
      .first()) as { total: number | string; occupied: number | string | null; out_of_service: number | string | null } | undefined;
    const devices = (await applyHotelScope(db('devices'), 'hotel_id', scope).groupBy('status').select('status').count({ n: '*' })) as ({ status: string } & Count)[];
    const unassigned = num(
      (await applyHotelScope(db('devices'), 'hotel_id', scope).whereNull('room_id').count({ n: '*' }).first()) as Count | undefined,
    );
    const byStatus = (s: string) => num(devices.find((d) => d.status === s));
    return {
      hotels: { total: hotels.reduce((a, h) => a + Number(h.n), 0), active: num(hotels.find((h) => h.status === 'active')) },
      rooms: { total: Number(rooms?.total ?? 0), occupied: Number(rooms?.occupied ?? 0), outOfService: Number(rooms?.out_of_service ?? 0) },
      devices: {
        total: devices.reduce((a, d) => a + Number(d.n), 0),
        online: byStatus('online'),
        offline: byStatus('offline'),
        warning: byStatus('warning'),
        unassigned,
      },
      alerts: await new AlertRepository().countActive(scope),
      generatedAt: new Date().toISOString(),
    };
  }

  /** Online/offline/warning totals per snapshot time across the caller's hotels. */
  async trends(scope: HotelScope, hours: number): Promise<FleetTrendPoint[]> {
    const since = new Date(Date.now() - hours * 3_600_000).toISOString();
    const q = db('fleet_snapshots')
      .where('taken_at', '>=', since)
      .groupBy('taken_at')
      .select('taken_at')
      .sum({ online: 'online', offline: 'offline', warning: 'warning' })
      .orderBy('taken_at');
    if (!scope.all) q.whereIn('hotel_id', [...scope.hotelIds]);
    const rows = (await q) as { taken_at: string | Date; online: number | string; offline: number | string; warning: number | string }[];
    return rows.map((r) => ({ at: toIsoRequired(r.taken_at), online: Number(r.online), offline: Number(r.offline), warning: Number(r.warning) }));
  }

  private async breakdown(scope: HotelScope, column: string, limit = 8): Promise<BreakdownItem[]> {
    const rows = (await applyHotelScope(db('devices'), 'hotel_id', scope)
      .groupBy(column)
      .select({ label: column })
      .count({ n: '*' })
      .orderBy('n', 'desc')
      .limit(limit)) as { label: string; n: number | string }[];
    return rows.map((r) => ({ label: r.label || 'Unknown', count: Number(r.n) }));
  }

  brands(scope: HotelScope) {
    return this.breakdown(scope, 'manufacturer');
  }

  launcherVersions(scope: HotelScope) {
    return this.breakdown(scope, 'launcher_version');
  }

  androidVersions(scope: HotelScope) {
    return this.breakdown(scope, 'android_version');
  }

  async systemHealth(realtime: { adminClients: number; deviceClients: number }): Promise<SystemHealth> {
    let latencyMs: number | null = null;
    let dbStatus: 'up' | 'down' = 'up';
    const started = Date.now();
    try {
      await db.raw('select 1');
      latencyMs = Date.now() - started;
    } catch {
      dbStatus = 'down';
    }
    const mem = process.memoryUsage();
    return {
      status: dbStatus === 'up' ? 'ok' : 'degraded',
      uptimeSeconds: Math.round(process.uptime()),
      version: appVersion,
      nodeVersion: process.version,
      memory: { rssMb: Math.round(mem.rss / 1048576), heapUsedMb: Math.round(mem.heapUsed / 1048576) },
      loadAverage: os.loadavg().map((v) => Math.round(v * 100) / 100),
      database: { client: env.DB_CLIENT, latencyMs, status: dbStatus },
      realtime,
    };
  }
}

export const dashboardService = new DashboardService();
