import { randomUUID } from 'node:crypto';
import type { Alert, AlertSeverity, Paginated } from '@hle/shared';
import { toAlert, type AlertRow } from '../models/fleet.model.js';
import { AlertRepository, type AlertListFilter } from '../repositories/alert.repository.js';
import { eventBus } from '../realtime/event-bus.js';
import { Errors } from '../utils/errors.js';
import { nowIso } from '../utils/time.js';
import { alertRules } from './alert-rules.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import type { RequestContext } from './request-context.js';

export interface RaiseAlertInput {
  hotelId: string | null;
  deviceId: string | null;
  type: string;
  severity: AlertSeverity;
  message: string;
  details?: Record<string, unknown>;
  /** Raise even in a maintenance window: for guest requests rather than faults. */
  ignoreMaintenance?: boolean;
}

export class AlertService {
  constructor(private readonly alerts = new AlertRepository()) {}

  private async publish(id: string): Promise<Alert> {
    const row = await this.alerts.findDetailed(id);
    if (!row) throw Errors.notFound('Alert');
    const alert = toAlert(row);
    eventBus.emit('alert.changed', alert);
    return alert;
  }

  /**
   * Raises an alert unless the same device (or, for a hotel-wide alert, the hotel) already has an
   * unresolved alert of that type, or the hotel is in a maintenance window (unless `ignoreMaintenance`).
   */
  async raise(input: RaiseAlertInput): Promise<Alert | null> {
    if (input.deviceId && (await this.alerts.findActive(input.deviceId, input.type))) return null;
    if (!input.deviceId && input.hotelId && (await this.alerts.findActiveForHotel(input.hotelId, input.type))) return null;
    if (input.hotelId && !input.ignoreMaintenance && (await alertRules.inMaintenance()).has(input.hotelId)) return null;
    const row: AlertRow = {
      id: randomUUID(),
      hotel_id: input.hotelId,
      device_id: input.deviceId,
      type: input.type,
      severity: input.severity,
      message: input.message,
      status: 'open',
      details: input.details ?? null,
      raised_at: nowIso(),
      acknowledged_at: null,
      acknowledged_by: null,
      resolved_at: null,
    };
    await this.alerts.insert(row);
    const alert = await this.publish(row.id);
    eventBus.emit('alert.raised', alert);
    return alert;
  }

  private async close(id: string): Promise<Alert> {
    await this.alerts.update(id, { status: 'resolved', resolved_at: nowIso() });
    const alert = await this.publish(id);
    eventBus.emit('alert.resolved', alert);
    return alert;
  }

  /**
   * Brings a TV's alerts of `types` in line with what its last heartbeat showed: raises the
   * current issues that have no open alert and resolves the open ones that cleared. One query
   * when nothing changed, which is almost every heartbeat.
   */
  async syncDevice(hotelId: string | null, deviceId: string, types: readonly string[], issues: Omit<RaiseAlertInput, 'hotelId' | 'deviceId'>[]): Promise<void> {
    const active = await this.alerts.activeTypesForDevice(deviceId, types);
    const current = new Set(issues.map((i) => i.type));
    for (const issue of issues) if (!active.has(issue.type)) await this.raise({ ...issue, hotelId, deviceId });
    for (const [type, id] of active) if (!current.has(type)) await this.close(id);
  }

  /** Resolves the unresolved alert of a type for a device, if one exists. */
  async resolveForDevice(deviceId: string, type: string): Promise<void> {
    const active = await this.alerts.findActive(deviceId, type);
    if (active) await this.close(active.id);
  }

  /** Resolves the unresolved hotel-wide alert of a type, if one exists. */
  async resolveForHotel(hotelId: string, type: string): Promise<void> {
    const active = await this.alerts.findActiveForHotel(hotelId, type);
    if (active) await this.close(active.id);
  }

  /** Resolves an alert whose condition no longer applies (its rule was turned off). */
  async resolveById(id: string): Promise<void> {
    await this.close(id);
  }

  list(scope: HotelScope, filter: AlertListFilter, page: { page: number; pageSize: number }): Promise<Paginated<Alert>> {
    return this.alerts.list(scope, filter, page, (rows) => rows.map(toAlert));
  }

  async acknowledge(ctx: RequestContext & { actorId: string }, scope: HotelScope, id: string): Promise<Alert> {
    const row = await this.alerts.findDetailed(id);
    if (!row) throw Errors.notFound('Alert');
    assertHotelAccess(scope, row.hotel_id, 'Alert');
    if (row.status !== 'open') throw Errors.conflict(`Alert is already ${row.status}`);
    await this.alerts.update(id, { status: 'acknowledged', acknowledged_at: nowIso(), acknowledged_by: ctx.actorId });
    await auditService.record(ctx, { action: 'alert.acknowledge', entityType: 'alert', entityId: id, metadata: { type: row.type, deviceId: row.device_id } });
    return this.publish(id);
  }

  async resolve(ctx: RequestContext & { actorId: string }, scope: HotelScope, id: string): Promise<Alert> {
    const row = await this.alerts.findDetailed(id);
    if (!row) throw Errors.notFound('Alert');
    assertHotelAccess(scope, row.hotel_id, 'Alert');
    if (row.status === 'resolved') throw Errors.conflict('Alert is already resolved');
    await auditService.record(ctx, { action: 'alert.resolve', entityType: 'alert', entityId: id, metadata: { type: row.type, deviceId: row.device_id } });
    return this.close(id);
  }
}

export const alertService = new AlertService();
