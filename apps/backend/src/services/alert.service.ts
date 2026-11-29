import { randomUUID } from 'node:crypto';
import type { Alert, AlertSeverity, Paginated } from '@hle/shared';
import { toAlert, type AlertRow } from '../models/fleet.model.js';
import { AlertRepository, type AlertListFilter } from '../repositories/alert.repository.js';
import { eventBus } from '../realtime/event-bus.js';
import { Errors } from '../utils/errors.js';
import { nowIso } from '../utils/time.js';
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

  /** Raises an alert unless the same device already has an unresolved alert of that type. */
  async raise(input: RaiseAlertInput): Promise<Alert | null> {
    if (input.deviceId && (await this.alerts.findActive(input.deviceId, input.type))) return null;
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
    return this.publish(row.id);
  }

  /** Resolves the unresolved alert of a type for a device, if one exists. */
  async resolveForDevice(deviceId: string, type: string): Promise<void> {
    const active = await this.alerts.findActive(deviceId, type);
    if (!active) return;
    await this.alerts.update(active.id, { status: 'resolved', resolved_at: nowIso() });
    await this.publish(active.id);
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
    await this.alerts.update(id, { status: 'resolved', resolved_at: nowIso() });
    await auditService.record(ctx, { action: 'alert.resolve', entityType: 'alert', entityId: id, metadata: { type: row.type, deviceId: row.device_id } });
    return this.publish(id);
  }
}

export const alertService = new AlertService();
