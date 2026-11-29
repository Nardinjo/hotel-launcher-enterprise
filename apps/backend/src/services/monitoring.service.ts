import { randomUUID } from 'node:crypto';
import {
  ALERT_RULE_TYPES,
  HOTEL_OUTAGE_MIN_DEVICES,
  MAINTENANCE_MAX_DAYS,
  type AlertRuleSet,
  type AlertRuleType,
  type AlertTypeStats,
  type MaintenanceWindow,
  type MaintenanceWindowInput,
  type MonitoringOverview,
  type MonitoringRules,
} from '@hle/shared';
import { db } from '../database/knex.js';
import { AlertRepository } from '../repositories/alert.repository.js';
import { MonitoringRepository, type MaintenanceListRow } from '../repositories/monitoring.repository.js';
import { Errors } from '../utils/errors.js';
import { nowIso, toIsoRequired } from '../utils/time.js';
import { alertRules } from './alert-rules.js';
import { alertService } from './alert.service.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, canAccessHotel, type HotelScope } from './hotel-scope.js';
import type { Actor } from './user.service.js';

const DAY_MS = 86_400_000;
/** Ended windows stay listed this long, so a recent one can still be checked. */
const MAINTENANCE_HISTORY_DAYS = 7;

const invalid = (path: string, message: string) => Errors.validation([{ path, message }]);

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Whether a hotel's share of offline TVs is an outage under the rule. */
export function isOutage(total: number, offline: number, thresholdPercent: number): boolean {
  return total >= HOTEL_OUTAGE_MIN_DEVICES && (offline / total) * 100 >= thresholdPercent;
}

export class MonitoringService {
  constructor(
    private readonly repo = new MonitoringRepository(),
    private readonly alerts = new AlertRepository(),
  ) {}

  // ---- Rules ----

  async rules(scope: HotelScope): Promise<MonitoringRules> {
    const { defaults, overrides } = await alertRules.stored();
    const ids = [...overrides.keys()].filter((id) => canAccessHotel(scope, id));
    const names = new Map(((await db('hotels').whereIn('id', ids).select('id', 'name')) as { id: string; name: string }[]).map((h) => [h.id, h.name]));
    return {
      defaults,
      hotels: ids
        .filter((id) => names.has(id))
        .map((id) => ({ hotelId: id, hotelName: names.get(id)!, overrides: overrides.get(id)! }))
        .sort((a, b) => a.hotelName.localeCompare(b.hotelName)),
    };
  }

  async setDefaults(actor: Actor, rules: AlertRuleSet): Promise<MonitoringRules> {
    if (!actor.hotelScope.all) throw Errors.forbidden('Only staff with access to every hotel can change the default rules');
    await this.saveRules(actor, 'default', null, rules);
    return this.rules(actor.hotelScope);
  }

  async setHotelRules(actor: Actor, hotelId: string, overrides: Partial<AlertRuleSet>): Promise<MonitoringRules> {
    assertHotelAccess(actor.hotelScope, hotelId);
    if (!(await db('hotels').where({ id: hotelId }).first('id'))) throw Errors.notFound('Hotel');
    await this.saveRules(actor, hotelId, hotelId, overrides);
    return this.rules(actor.hotelScope);
  }

  private async saveRules(actor: Actor, scope: string, hotelId: string | null, rules: Partial<AlertRuleSet>): Promise<void> {
    const now = nowIso();
    const rows = ALERT_RULE_TYPES.flatMap((type) => {
      const r = rules[type];
      return r ? [{ type, enabled: r.enabled, severity: r.severity, threshold: r.threshold, updated_by: actor.ctx.actorId, updated_at: now }] : [];
    });
    await db.transaction(async (trx) => {
      await new MonitoringRepository(trx).replaceRules(scope, hotelId, rows);
      await auditService.record(actor.ctx, { action: 'monitoring.rules_update', entityType: hotelId ? 'hotel' : 'alert_rules', entityId: hotelId ?? undefined, metadata: { scope: hotelId ? 'hotel' : 'default', rules } }, trx);
    });
    alertRules.invalidate();
    await this.closeDisabled();
  }

  /** Resolves unresolved alerts whose rule is now off for their hotel. */
  private async closeDisabled(): Promise<void> {
    for (const a of await this.alerts.activeOfTypes([...ALERT_RULE_TYPES])) {
      const rules = await alertRules.forHotel(a.hotel_id);
      if (!rules[a.type as AlertRuleType].enabled) await alertService.resolveById(a.id);
    }
  }

  // ---- Evaluation ----

  /** Raises and clears the alerts that depend on time rather than heartbeats: offline TVs and hotel outages. */
  async evaluate(now = Date.now()): Promise<{ offline: number; outages: number }> {
    const { defaults, overrides } = await alertRules.stored();
    const offlineRules = [defaults.device_offline, ...[...overrides.values()].flatMap((o) => (o.device_offline ? [o.device_offline] : []))].filter((r) => r.enabled);
    let offline = 0;
    if (offlineRules.length) {
      const shortest = Math.min(...offlineRules.map((r) => r.threshold));
      for (const d of await this.repo.silentDevices(new Date(now - shortest * 60_000).toISOString())) {
        const rule = (await alertRules.forHotel(d.hotel_id)).device_offline;
        if (!rule.enabled || Date.parse(toIsoRequired(d.last_seen_at)) > now - rule.threshold * 60_000) continue;
        const raised = await alertService.raise({
          hotelId: d.hotel_id,
          deviceId: d.id,
          type: 'device_offline',
          severity: rule.severity,
          message: `Offline for more than ${rule.threshold} ${rule.threshold === 1 ? 'minute' : 'minutes'}`,
          details: { lastSeenAt: toIsoRequired(d.last_seen_at), thresholdMinutes: rule.threshold },
        });
        if (raised) offline++;
      }
    }

    let outages = 0;
    for (const h of await this.repo.hotelCounts()) {
      const rule = (await alertRules.forHotel(h.hotel_id)).hotel_outage;
      if (rule.enabled && isOutage(h.total, h.offline, rule.threshold)) {
        const pct = Math.round((h.offline / h.total) * 100);
        const raised = await alertService.raise({
          hotelId: h.hotel_id,
          deviceId: null,
          type: 'hotel_outage',
          severity: rule.severity,
          message: `${h.offline} of ${h.total} TVs are offline (${pct}%)`,
          details: { offline: h.offline, total: h.total, thresholdPercent: rule.threshold },
        });
        if (raised) outages++;
      } else {
        await alertService.resolveForHotel(h.hotel_id, 'hotel_outage');
      }
    }
    return { offline, outages };
  }

  // ---- Maintenance ----

  private toWindow(r: MaintenanceListRow, now = Date.now()): MaintenanceWindow {
    const startsAt = toIsoRequired(r.starts_at);
    const endsAt = toIsoRequired(r.ends_at);
    return {
      id: r.id,
      hotelId: r.hotel_id,
      hotelName: r.hotel_name,
      startsAt,
      endsAt,
      reason: r.reason,
      createdBy: r.created_by_email,
      createdAt: toIsoRequired(r.created_at),
      active: Date.parse(startsAt) <= now && Date.parse(endsAt) > now,
    };
  }

  async maintenance(scope: HotelScope, hotelId?: string): Promise<MaintenanceWindow[]> {
    const since = new Date(Date.now() - MAINTENANCE_HISTORY_DAYS * DAY_MS).toISOString();
    return (await this.repo.maintenance(scope, since, hotelId)).map((r) => this.toWindow(r));
  }

  async createMaintenance(actor: Actor, input: MaintenanceWindowInput): Promise<MaintenanceWindow> {
    assertHotelAccess(actor.hotelScope, input.hotelId);
    if (!(await db('hotels').where({ id: input.hotelId }).first('id'))) throw invalid('hotelId', 'Choose a hotel');
    const start = Date.parse(input.startsAt);
    const end = Date.parse(input.endsAt);
    if (end <= start) throw invalid('endsAt', 'The window must end after it starts');
    if (end <= Date.now()) throw invalid('endsAt', 'The window must end in the future');
    if (end - start > MAINTENANCE_MAX_DAYS * DAY_MS) throw invalid('endsAt', `A window can last at most ${MAINTENANCE_MAX_DAYS} days`);
    const id = randomUUID();
    await db.transaction(async (trx) => {
      await new MonitoringRepository(trx).insertMaintenance({
        id,
        hotel_id: input.hotelId,
        starts_at: new Date(start).toISOString(),
        ends_at: new Date(end).toISOString(),
        reason: input.reason,
        created_by: actor.ctx.actorId,
        created_at: nowIso(),
      });
      await auditService.record(actor.ctx, { action: 'maintenance.create', entityType: 'hotel', entityId: input.hotelId, metadata: { windowId: id, startsAt: input.startsAt, endsAt: input.endsAt, reason: input.reason } }, trx);
    });
    alertRules.invalidate();
    return this.toWindow((await this.repo.maintenanceWindow(id))!);
  }

  /** Deletes a window that has not started, or ends a running one now. */
  async endMaintenance(actor: Actor, id: string): Promise<void> {
    const w = await this.repo.maintenanceWindow(id);
    if (!w) throw Errors.notFound('Maintenance window');
    assertHotelAccess(actor.hotelScope, w.hotel_id, 'Maintenance window');
    const now = Date.now();
    if (Date.parse(toIsoRequired(w.ends_at)) <= now) throw Errors.conflict('This window has already ended');
    const started = Date.parse(toIsoRequired(w.starts_at)) <= now;
    await db.transaction(async (trx) => {
      const repo = new MonitoringRepository(trx);
      if (started) await repo.updateMaintenance(id, { ends_at: new Date(now).toISOString() });
      else await repo.deleteMaintenance(id);
      await auditService.record(actor.ctx, { action: started ? 'maintenance.end' : 'maintenance.delete', entityType: 'hotel', entityId: w.hotel_id, metadata: { windowId: id } }, trx);
    });
    alertRules.invalidate();
  }

  // ---- Overview ----

  async overview(scope: HotelScope, days: number, hotelId?: string): Promise<MonitoringOverview> {
    if (hotelId) assertHotelAccess(scope, hotelId);
    const now = Date.now();
    const firstDay = new Date(Math.floor(now / DAY_MS) * DAY_MS - (days - 1) * DAY_MS);
    const since = firstDay.toISOString();
    const [counts, alertCounts, maintenance, facts] = await Promise.all([
      this.repo.hotelCounts(),
      this.repo.activeAlertCounts(scope),
      alertRules.inMaintenance(),
      this.repo.alertFacts(scope, since, hotelId),
    ]);

    const hotels = counts
      .filter((h) => canAccessHotel(scope, h.hotel_id) && (!hotelId || h.hotel_id === hotelId))
      .map((h) => ({
        hotelId: h.hotel_id,
        hotelName: h.hotel_name,
        total: h.total,
        online: h.online,
        warning: h.warning,
        offline: h.offline,
        activeAlerts: alertCounts.get(h.hotel_id)?.active ?? 0,
        criticalAlerts: alertCounts.get(h.hotel_id)?.critical ?? 0,
        maintenanceUntil: maintenance.get(h.hotel_id) ?? null,
      }));

    const trend = Array.from({ length: days }, (_, i) => ({ day: new Date(firstDay.getTime() + i * DAY_MS).toISOString().slice(0, 10), info: 0, warning: 0, critical: 0 }));
    const byDay = new Map(trend.map((t) => [t.day, t]));
    const types = new Map<string, { active: number; raised: number; minutes: number[] }>();
    const perDevice = new Map<string, number>();
    for (const f of facts) {
      const raisedAt = toIsoRequired(f.raised_at);
      const inPeriod = raisedAt >= since;
      const t = types.get(f.type) ?? { active: 0, raised: 0, minutes: [] };
      if (!f.resolved_at) t.active++;
      if (inPeriod) {
        t.raised++;
        const day = byDay.get(raisedAt.slice(0, 10));
        if (day && (f.severity === 'info' || f.severity === 'warning' || f.severity === 'critical')) day[f.severity]++;
        if (f.device_id) perDevice.set(f.device_id, (perDevice.get(f.device_id) ?? 0) + 1);
      }
      if (f.resolved_at && toIsoRequired(f.resolved_at) >= since) t.minutes.push((Date.parse(toIsoRequired(f.resolved_at)) - Date.parse(raisedAt)) / 60_000);
      types.set(f.type, t);
    }
    const byType: AlertTypeStats[] = [...types.entries()]
      .map(([type, t]) => {
        const m = median(t.minutes);
        return { type, active: t.active, raised: t.raised, medianMinutesToResolve: m === null ? null : Math.round(m) };
      })
      .sort((a, b) => b.active - a.active || b.raised - a.raised || a.type.localeCompare(b.type));

    const top = [...perDevice.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const names = new Map((await this.repo.devicesByIds(top.map(([id]) => id))).map((d) => [d.id, d]));
    return {
      days,
      hotels,
      trend,
      byType,
      noisiestDevices: top.flatMap(([id, n]) => {
        const d = names.get(id);
        return d ? [{ deviceId: id, deviceName: d.name, hotelName: d.hotel_name, alerts: n }] : [];
      }),
      generatedAt: new Date(now).toISOString(),
    };
  }
}

export const monitoringService = new MonitoringService();
