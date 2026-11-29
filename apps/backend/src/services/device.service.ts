import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  DEVICE_OFFLINE_AFTER_SECONDS,
  DEVICE_WARNING_THRESHOLDS,
  type Device,
  type DeviceConfig,
  type DeviceHeartbeat,
  type DeviceMetrics,
  type DeviceRegistrationRequest,
  type DeviceRegistrationResponse,
  type DeviceStatus,
  type Paginated,
} from '@hle/shared';
import { db } from '../database/knex.js';
import { hotelGuestLanguages, hotelLogoUrl, toDevice, type DeviceRow } from '../models/fleet.model.js';
import { DeviceRepository, type DEVICE_SORT_COLUMNS, type DeviceListFilter } from '../repositories/device.repository.js';
import { EnrollmentRepository } from '../repositories/enrollment.repository.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { StayRepository } from '../repositories/stay.repository.js';
import { RoomRepository } from '../repositories/room.repository.js';
import { eventBus } from '../realtime/event-bus.js';
import { Errors } from '../utils/errors.js';
import { nowIso, parseJson } from '../utils/time.js';
import { alertService, type AlertService } from './alert.service.js';
import { auditService } from './audit.service.js';
import { hashEnrollmentCode } from './enrollment.service.js';
import { assertHotelAccess, type HotelScope } from './hotel-scope.js';
import type { RequestContext } from './request-context.js';
import type { Actor } from './user.service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

interface HealthIssue {
  type: string;
  message: string;
  details: Record<string, unknown>;
}

/** Evaluates heartbeat metrics against warning thresholds. */
export function evaluateHealth(m: DeviceMetrics): HealthIssue[] {
  const issues: HealthIssue[] = [];
  if (m.temperatureC !== undefined && m.temperatureC >= DEVICE_WARNING_THRESHOLDS.temperatureC) {
    issues.push({ type: 'device_high_temperature', message: `Temperature is ${m.temperatureC.toFixed(0)} °C`, details: { temperatureC: m.temperatureC } });
  }
  if (m.storageTotalMb && m.storageUsedMb !== undefined) {
    const freePct = ((m.storageTotalMb - m.storageUsedMb) / m.storageTotalMb) * 100;
    if (freePct < DEVICE_WARNING_THRESHOLDS.storageFreePercent) {
      issues.push({ type: 'device_low_storage', message: `Only ${freePct.toFixed(1)}% storage free`, details: { freePercent: freePct } });
    }
  }
  if (m.memoryTotalMb && m.memoryUsedMb !== undefined) {
    const freePct = ((m.memoryTotalMb - m.memoryUsedMb) / m.memoryTotalMb) * 100;
    if (freePct < DEVICE_WARNING_THRESHOLDS.memoryFreePercent) {
      issues.push({ type: 'device_low_memory', message: `Only ${freePct.toFixed(1)}% memory free`, details: { freePercent: freePct } });
    }
  }
  return issues;
}

const HEALTH_ALERT_TYPES = ['device_high_temperature', 'device_low_storage', 'device_low_memory'];

export class DeviceService {
  constructor(
    private readonly devices = new DeviceRepository(),
    private readonly alerts: AlertService = alertService,
  ) {}

  private async publish(id: string): Promise<Device | null> {
    const row = await this.devices.findDetailed(id);
    if (!row) return null;
    const device = toDevice(row);
    eventBus.emit('device.updated', device);
    return device;
  }

  async register(input: DeviceRegistrationRequest, ctx: RequestContext): Promise<DeviceRegistrationResponse> {
    const tokens = new EnrollmentRepository();
    const token = await tokens.findByHash(hashEnrollmentCode(input.enrollmentCode));
    const fail = async (reason: string) => {
      await auditService.recordSafe(ctx, { action: 'device.register', outcome: 'failure', actorEmail: null, metadata: { reason, hardwareId: input.hardwareId } });
      return Errors.unauthorized('Enrollment code is invalid or expired', 'INVALID_ENROLLMENT_CODE');
    };
    if (!token) throw await fail('unknown_code');
    const now = nowIso();
    const hotel = await new HotelRepository().findById(token.hotel_id);
    if (!hotel) throw await fail('hotel_missing');

    const secret = randomBytes(32).toString('base64url');
    const existing = await this.devices.findByHardwareId(input.hardwareId);
    const deviceId = existing?.id ?? randomUUID();
    const facts = {
      serial: input.serial ?? '',
      mac_address: input.macAddress ?? '',
      manufacturer: input.manufacturer ?? '',
      model: input.model ?? '',
      android_version: input.androidVersion ?? '',
      sdk_int: input.sdkInt ?? 0,
      launcher_version: input.launcherVersion ?? '',
      ip_address: ctx.ipAddress ?? '',
    };

    const exhausted = Symbol('exhausted');
    const outcome = await db.transaction(async (trx) => {
      if (!(await tokens.withTransaction(trx).consume(token.id, now))) return exhausted;
      const repo = this.devices.withTransaction(trx);
      if (existing) {
        // Re-enrolment (factory reset, new launcher install): keep history, issue a new secret.
        await repo.update(deviceId, {
          ...facts,
          secret_hash: hashSecret(secret),
          hotel_id: hotel.id,
          room_id: existing.hotel_id === hotel.id ? existing.room_id : null,
          status: 'offline',
          updated_at: now,
        });
      } else {
        await repo.insert({
          id: deviceId,
          hotel_id: hotel.id,
          room_id: null,
          name: [input.manufacturer, input.model].filter(Boolean).join(' ') || 'Android TV',
          hardware_id: input.hardwareId,
          secret_hash: hashSecret(secret),
          ...facts,
          status: 'offline',
          metrics: null,
          last_seen_at: null,
          registered_at: now,
          updated_at: now,
        });
      }
      await auditService.record(
        { ...ctx, actorId: null, actorEmail: null },
        { action: 'device.register', entityType: 'device', entityId: deviceId, metadata: { hotelId: hotel.id, enrollmentTokenId: token.id, reEnrolled: Boolean(existing), model: facts.model } },
        trx,
      );
      return deviceId;
    });
    // Audit the failure outside the transaction: SQLite has a single connection.
    if (outcome === exhausted) throw await fail('exhausted_or_expired');
    if (existing) eventBus.emit('device.revoked', { deviceId });
    await this.publish(deviceId);
    return { deviceId, deviceSecret: secret, hotelId: hotel.id, hotelName: hotel.name };
  }

  /** Verifies a device's credentials. Returns null when they don't match. */
  async authenticate(deviceId: string, secret: string): Promise<DeviceRow | null> {
    if (!UUID_RE.test(deviceId)) return null;
    const row = await this.devices.findById(deviceId);
    if (!row) return null;
    const a = Buffer.from(row.secret_hash, 'hex');
    const b = Buffer.from(hashSecret(secret), 'hex');
    return a.length === b.length && timingSafeEqual(a, b) ? row : null;
  }

  async heartbeat(deviceId: string, payload: DeviceHeartbeat, ipAddress: string | null): Promise<DeviceStatus> {
    const row = await this.devices.findById(deviceId);
    if (!row) throw Errors.notFound('Device');
    const issues = evaluateHealth(payload.metrics);
    const status: DeviceStatus = issues.length ? 'warning' : 'online';
    const wasOffline = row.status === 'offline';
    await this.devices.update(deviceId, {
      status,
      metrics: payload.metrics,
      last_seen_at: nowIso(),
      updated_at: nowIso(),
      ...(payload.launcherVersion ? { launcher_version: payload.launcherVersion } : {}),
      ...(payload.ipAddress || ipAddress ? { ip_address: payload.ipAddress ?? ipAddress ?? '' } : {}),
    });
    const raised = new Set(issues.map((i) => i.type));
    for (const issue of issues) {
      await this.alerts.raise({ hotelId: row.hotel_id, deviceId, type: issue.type, severity: 'warning', message: issue.message, details: issue.details });
    }
    for (const type of HEALTH_ALERT_TYPES) if (!raised.has(type)) await this.alerts.resolveForDevice(deviceId, type);
    if (wasOffline) eventBus.emit('device.online', { deviceId, hotelId: row.hotel_id });
    await this.publish(deviceId);
    return status;
  }

  async markOffline(deviceId: string): Promise<void> {
    const row = await this.devices.findById(deviceId);
    if (!row || row.status === 'offline') return;
    await this.devices.update(deviceId, { status: 'offline', updated_at: nowIso() });
    eventBus.emit('device.offline', { deviceId, hotelId: row.hotel_id });
    await this.publish(deviceId);
  }

  /** Marks devices offline whose heartbeats stopped without a clean disconnect. */
  async sweepStale(): Promise<number> {
    const cutoff = new Date(Date.now() - DEVICE_OFFLINE_AFTER_SECONDS * 1000).toISOString();
    const stale = await this.devices.findStale(cutoff);
    for (const d of stale) await this.markOffline(d.id);
    return stale.length;
  }

  list(scope: HotelScope, filter: DeviceListFilter, page: { page: number; pageSize: number }, sort: keyof typeof DEVICE_SORT_COLUMNS, order: 'asc' | 'desc'): Promise<Paginated<Device>> {
    return this.devices.list(scope, filter, page, sort, order, (rows) => rows.map(toDevice));
  }

  async get(scope: HotelScope, id: string): Promise<Device> {
    const row = await this.devices.findDetailed(id);
    if (!row) throw Errors.notFound('Device');
    assertHotelAccess(scope, row.hotel_id, 'Device');
    return toDevice(row);
  }

  /** Everything the TV needs to render its guest home screen. */
  async config(deviceId: string): Promise<DeviceConfig> {
    const device = await this.devices.findById(deviceId);
    if (!device) throw Errors.notFound('Device');
    const hotel = device.hotel_id ? await new HotelRepository().findById(device.hotel_id) : undefined;
    const room = device.room_id ? await new RoomRepository().findById(device.room_id) : undefined;
    const stay = room ? await new StayRepository().findOpen(room.id) : undefined;
    return {
      device: { id: device.id, name: device.name },
      hotel: hotel
        ? {
            id: hotel.id,
            name: hotel.name,
            timezone: hotel.timezone,
            phone: hotel.phone,
            defaultLanguage: hotel.default_language,
            guestLanguages: hotelGuestLanguages(hotel),
            welcomeMessages: parseJson<Record<string, string>>(hotel.welcome_messages) ?? {},
            checkInTime: hotel.check_in_time,
            checkOutTime: hotel.check_out_time,
            wifiSsid: hotel.wifi_ssid,
            wifiPassword: hotel.wifi_password,
            logoUrl: hotelLogoUrl(hotel),
            accentColor: hotel.accent_color,
          }
        : null,
      room: room ? { id: room.id, number: room.number, floor: room.floor } : null,
      guest: stay ? { name: stay.guest_name, language: stay.language, departureDate: stay.departure_date } : null,
      generatedAt: nowIso(),
    };
  }

  async update(actor: Actor, id: string, input: { name?: string; roomId?: string | null }): Promise<Device> {
    const existing = await this.devices.findById(id);
    if (!existing) throw Errors.notFound('Device');
    assertHotelAccess(actor.hotelScope, existing.hotel_id, 'Device');
    const patch: Partial<DeviceRow> = {};
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (input.name !== undefined && input.name !== existing.name) {
      patch.name = input.name;
      changes.name = { from: existing.name, to: input.name };
    }
    if (input.roomId !== undefined && input.roomId !== existing.room_id) {
      if (input.roomId !== null) {
        const room = await new RoomRepository().findById(input.roomId);
        if (!room || room.hotel_id !== existing.hotel_id) throw Errors.validation([{ path: 'roomId', message: "Room does not belong to this TV's hotel" }]);
      }
      patch.room_id = input.roomId;
      changes.roomId = { from: existing.room_id, to: input.roomId };
    }
    if (Object.keys(changes).length) {
      await db.transaction(async (trx) => {
        await this.devices.withTransaction(trx).update(id, { ...patch, updated_at: nowIso() });
        await auditService.record(actor.ctx, { action: 'device.update', entityType: 'device', entityId: id, metadata: { changes } }, trx);
      });
      await this.publish(id);
      eventBus.emit('device.config_changed', { deviceId: id });
    }
    return this.get(actor.hotelScope, id);
  }

  async delete(actor: Actor, id: string): Promise<void> {
    const existing = await this.devices.findById(id);
    if (!existing) throw Errors.notFound('Device');
    assertHotelAccess(actor.hotelScope, existing.hotel_id, 'Device');
    await db.transaction(async (trx) => {
      await this.devices.withTransaction(trx).delete(id);
      await auditService.record(actor.ctx, { action: 'device.delete', entityType: 'device', entityId: id, metadata: { name: existing.name, hotelId: existing.hotel_id, hardwareId: existing.hardware_id } }, trx);
    });
    eventBus.emit('device.revoked', { deviceId: id });
    eventBus.emit('device.offline', { deviceId: id, hotelId: existing.hotel_id });
  }
}

export const deviceService = new DeviceService();
